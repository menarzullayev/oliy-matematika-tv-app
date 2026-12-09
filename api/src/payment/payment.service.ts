import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { join } from "path";
import { PAID_TIERS } from "@malakapro/shared";
import { PrismaService } from "../prisma/prisma.service";
import { STORAGE_PROVIDER, StorageProvider } from "../storage/storage.provider";
import { PAYMENT_PROVIDER, PaymentProvider } from "./payment.provider";
import { tierCatalog } from "./tiers";
import { PRICING_PORT, type PricingPort } from "./application/pricing.port";

interface CreateRequestDto {
  tier: string;
  ext?: string;
  mime?: string;
  base64?: string; // chek rasmi (base64) — ixtiyoriy (keyin yuklash mumkin)
  planCode?: string; // narx dvigateli tarifi (berilsa narx SERVERda quote'dan olinadi)
  promoCode?: string;
}

const MAX_RECEIPT_BYTES = Number(process.env.RECEIPT_MAX_BYTES ?? 5 * 1024 * 1024); // 5MB

@Injectable()
export class PaymentService implements OnModuleInit {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    @Inject(PRICING_PORT) private readonly pricing: PricingPort,
  ) {}

  /** Boot'da bir marta — deploy paytida allaqachon muddati o'tganlarni darhol tozalaydi. */
  onModuleInit(): void {
    void this.reconcileExpiredPremium().catch((e) =>
      this.logger.warn(`boot premium reconcile xato: ${(e as Error).message}`),
    );
  }

  /**
   * [FIX] Obuna muddati tugaganda `user.isPremium` DOIMIY `true` bo'lib qolardi
   * (gate'lar xom flag'ni o'qiydi) → tugagan obunachi premium kontentni ko'raverardi.
   * Bu cron muddati o'tgan active obunalarni `expired` qiladi va boshqa aktiv obunasi
   * bo'lmagan userlarga `isPremium=false` beradi (admin/superadmin ROL orqali ochiq qoladi).
   */
  @Cron(CronExpression.EVERY_HOUR, { name: "premium-expiry-reconcile" })
  async reconcileExpiredPremium(): Promise<{ expiredSubs: number; clearedUsers: number }> {
    const now = new Date();
    const expiring = await this.prisma.subscription.findMany({
      where: { status: "active", expiresAt: { not: null, lt: now } },
      select: { id: true, userId: true },
    });
    if (expiring.length === 0) return { expiredSubs: 0, clearedUsers: 0 };

    await this.prisma.subscription.updateMany({
      where: { id: { in: expiring.map((s) => s.id) } },
      data: { status: "expired" },
    });

    const userIds = [...new Set(expiring.map((s) => s.userId))];
    let clearedUsers = 0;
    for (const userId of userIds) {
      // Muddatsiz (expiresAt=null) yoki hali amal qiladigan aktiv obuna qolganmi?
      const stillActive = await this.prisma.subscription.count({
        where: { userId, status: "active", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      });
      if (stillActive === 0) {
        const res = await this.prisma.user.updateMany({
          where: { id: userId, isPremium: true },
          data: { isPremium: false },
        });
        clearedUsers += res.count;
      }
    }
    if (clearedUsers > 0 || expiring.length > 0) {
      this.logger.log(
        `premium reconcile: ${expiring.length} obuna expired, ${clearedUsers} user isPremium=false`,
      );
    }
    return { expiredSubs: expiring.length, clearedUsers };
  }

  /** Yagona sozlama qatorini (bo'lmasa yaratib) qaytaradi. */
  private async settings() {
    return this.prisma.paymentSettings.upsert({
      where: { id: "singleton" },
      create: { id: "singleton" },
      update: {},
    });
  }

  /** Tarif narxi (so'm) — PaymentSettings'дан. */
  private priceFor(tier: string, s: { priceStandart: number; pricePro: number }): number {
    if (tier === "standart") return s.priceStandart;
    if (tier === "pro") return s.pricePro;
    return 0;
  }

  /** Tariflar ro'yxati (narxlar bilan) — [FIX-7] lang bo'yicha lokalizatsiya. */
  async tiers(lang = "uz") {
    const s = await this.settings();
    return tierCatalog({ standart: s.priceStandart, pro: s.pricePro }, lang);
  }

  /** To'lov ko'rsatmalari — karta+summa (PaymentProvider orqali). */
  async instructions(tier: string, lang = "uz") {
    if (!(PAID_TIERS as readonly string[]).includes(tier)) {
      throw new BadRequestException("tier: standart | pro bo'lishi kerak");
    }
    const s = await this.settings();
    const amount = this.priceFor(tier, s);
    // [FIX-7] Lokalizatsiyalangan tarif nomi
    const tierName =
      tierCatalog({ standart: s.priceStandart, pro: s.pricePro }, lang).find((x) => x.tier === tier)
        ?.name ?? tier;
    const res = this.provider.initiate(
      { userId: "", tier, amount },
      {
        method: this.provider.method,
        cardNumber: s.cardNumber,
        cardHolder: s.cardHolder,
        instructions: s.instructions,
        amount,
      },
    );
    return { tier, tierName, ...res };
  }

  /** To'lov so'rovi yuboradi (chek base64 → StorageProvider). Pending yaratiladi. */
  async createRequest(userId: string, dto: CreateRequestDto) {
    // Chekni OLDINDAN tekshiramiz: xato bo'lsa promo band qilinmaydi / yetim qator qolmaydi.
    let receipt: Buffer | null = null;
    if (dto.base64) {
      receipt = Buffer.from(dto.base64, "base64");
      if (receipt.length === 0) throw new BadRequestException("Chek bo'sh");
      if (receipt.length > MAX_RECEIPT_BYTES) {
        throw new BadRequestException(`Chek juda katta (max ${MAX_RECEIPT_BYTES} bayt)`);
      }
    }
    let tier = dto.tier;
    let amount = 0;
    let snapshot: {
      planCode: string;
      promoCode: string | null;
      listPrice: number;
      durationDays: number | null;
    } | null = null;
    if (dto.planCode) {
      // Narx dvigateli: summa va muddat SERVER quote'dan (client summasi hech qachon qabul qilinmaydi).
      const q = await this.pricing.quoteFor(
        userId,
        String(dto.planCode),
        dto.promoCode,
        new Date(),
        true,
      );
      if (!(PAID_TIERS as readonly string[]).includes(q.tier)) {
        throw new BadRequestException("Bu tarif pullik tarif emas (standart | pro)");
      }
      if (q.finalPrice <= 0)
        throw new BadRequestException("To'lov summasi 0 bo'lgan tarif so'rovi qabul qilinmaydi");
      tier = q.tier;
      amount = q.finalPrice;
      const promo = q.appliedPromo;
      // P5: the promo is reserved before the request row exists; a crash after the reserve and before the create leaks one use.
      if (promo && !(await this.pricing.reservePromo(promo))) {
        throw new BadRequestException("Promo kod limiti tugagan");
      }
      snapshot = {
        planCode: q.plan,
        promoCode: promo,
        listPrice: q.listPrice,
        durationDays: q.durationDays,
      };
    } else {
      if (!(PAID_TIERS as readonly string[]).includes(dto.tier)) {
        throw new BadRequestException("tier: standart | pro bo'lishi kerak");
      }
      const s = await this.settings();
      amount = this.priceFor(dto.tier, s);
    }

    // Avval yozuv (id kerak — chek storage kalitini yasash uchun).
    const request = await this.prisma.paymentRequest.create({
      data: {
        userId,
        tier,
        amount,
        method: this.provider.method,
        status: "pending",
        ...(snapshot ?? {}),
      },
    });

    if (receipt) {
      const buffer = receipt;
      const ext = (dto.ext ?? "jpg").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);
      const key = join("receipts", `${request.id}${ext ? "." + ext : ""}`);
      await this.storage.put(key, buffer, dto.mime);
      await this.prisma.paymentRequest.update({
        where: { id: request.id },
        data: { receiptStorageKey: key },
      });
      request.receiptStorageKey = key;
    }

    return {
      id: request.id,
      tier: request.tier,
      amount: request.amount,
      status: request.status,
      hasReceipt: !!request.receiptStorageKey,
      createdAt: request.createdAt,
    };
  }

  /** Foydalanuvchining to'lov so'rovlari. */
  async myRequests(userId: string) {
    const rows = await this.prisma.paymentRequest.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return rows.map((r) => ({
      id: r.id,
      tier: r.tier,
      amount: r.amount,
      status: r.status,
      note: r.note,
      hasReceipt: !!r.receiptStorageKey,
      createdAt: r.createdAt,
      reviewedAt: r.reviewedAt,
    }));
  }

  /** Foydalanuvchining joriy obunasi (faol bo'lsa). */
  async myStatus(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("Foydalanuvchi topilmadi");
    const sub = await this.prisma.subscription.findFirst({
      where: { userId, status: "active", expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: "desc" },
    });
    return {
      isPremium: user.isPremium,
      tier: sub?.tier ?? "free",
      expiresAt: sub?.expiresAt ?? null,
      status: sub?.status ?? "none",
    };
  }

  /** Chekni admin ko'rish uchun signed URL (guard controllerда). */
  async receiptUrl(userId: string, requestId: string) {
    const req = await this.prisma.paymentRequest.findUnique({
      where: { id: requestId },
    });
    if (!req) throw new NotFoundException("To'lov so'rovi topilmadi");
    if (req.userId !== userId) throw new ForbiddenException();
    if (!req.receiptStorageKey) {
      throw new NotFoundException("Chek yuklanmagan");
    }
    return {
      requestId: req.id,
      url: this.storage.signedUrl(req.id, userId, Number(process.env.FILE_URL_TTL ?? 300)),
    };
  }
}
