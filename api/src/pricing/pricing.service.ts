import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { strictBody, optDate } from "../common/strict-body";
import { canTransition, isPurchasable, quote, validatePlanInput, type Promo } from "./pricing";

export const PLAN_FIELDS = [
  "code",
  "kind",
  "name",
  "description",
  "amount",
  "durationDays",
  "tier",
  "startsAt",
  "endsAt",
  "maxPerUser",
] as const;
/** Update: code/kind o'zgarmaydi (o'tgan to'lovlar ma'nosi buzilmasin). */
export const PLAN_UPDATE_FIELDS = [
  "name",
  "description",
  "amount",
  "durationDays",
  "tier",
  "startsAt",
  "endsAt",
  "maxPerUser",
] as const;
export const PROMO_FIELDS = [
  "code",
  "percentOff",
  "amountOff",
  "planCode",
  "expiresAt",
  "maxUses",
] as const;

const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);

@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- admin: tariflar ----------
  async createPlan(body: unknown) {
    const b = strictBody(body, PLAN_FIELDS);
    const data = {
      code: str(b.code),
      kind: str(b.kind),
      name: str(b.name),
      description: str(b.description),
      amount: b.amount as number,
      durationDays: (b.durationDays ?? null) as number | null,
      tier: str(b.tier, "standart"),
      status: "draft", // status faqat transition orqali o'zgaradi
      startsAt: optDate(b.startsAt, "startsAt"),
      endsAt: optDate(b.endsAt, "endsAt"),
      maxPerUser: (b.maxPerUser ?? null) as number | null,
    };
    if (!data.name.trim()) throw new BadRequestException("name majburiy");
    const errs = validatePlanInput(data);
    if (errs.length) throw new BadRequestException(errs.join("; "));
    if (await this.prisma.pricingPlan.findUnique({ where: { code: data.code } }))
      throw new ConflictException("Bunday code mavjud");
    return this.prisma.pricingPlan.create({ data });
  }

  async updatePlan(code: string, body: unknown) {
    const b = strictBody(body, PLAN_UPDATE_FIELDS);
    const cur = await this.prisma.pricingPlan.findUnique({ where: { code } });
    if (!cur) throw new NotFoundException("Tarif topilmadi");
    if (cur.status === "retired")
      throw new BadRequestException("Arxivlangan tarifni o'zgartirib bo'lmaydi");
    const merged = {
      ...cur,
      ...(b.name !== undefined ? { name: str(b.name) } : {}),
      ...(b.description !== undefined ? { description: str(b.description) } : {}),
      ...(b.amount !== undefined ? { amount: b.amount as number } : {}),
      ...(b.durationDays !== undefined ? { durationDays: b.durationDays as number | null } : {}),
      ...(b.tier !== undefined ? { tier: str(b.tier) } : {}),
      ...(b.startsAt !== undefined ? { startsAt: optDate(b.startsAt, "startsAt") } : {}),
      ...(b.endsAt !== undefined ? { endsAt: optDate(b.endsAt, "endsAt") } : {}),
      ...(b.maxPerUser !== undefined ? { maxPerUser: b.maxPerUser as number | null } : {}),
    };
    const errs = validatePlanInput(merged);
    if (errs.length) throw new BadRequestException(errs.join("; "));
    const {
      id: _id,
      createdAt: _c,
      updatedAt: _u,
      code: _code,
      kind: _k,
      status: _s,
      ...data
    } = merged;
    return this.prisma.pricingPlan.update({ where: { code }, data });
  }

  async setStatus(code: string, body: unknown) {
    const b = strictBody(body, ["status"] as const);
    const to = str(b.status);
    const cur = await this.prisma.pricingPlan.findUnique({ where: { code } });
    if (!cur) throw new NotFoundException("Tarif topilmadi");
    if (!canTransition(cur.status, to))
      throw new BadRequestException(`O'tish mumkin emas: ${cur.status} → ${to || "?"}`);
    return this.prisma.pricingPlan.update({ where: { code }, data: { status: to } });
  }

  listPlans() {
    return this.prisma.pricingPlan.findMany({ orderBy: { createdAt: "desc" } });
  }

  // ---------- admin: promolar ----------
  async createPromo(body: unknown) {
    const b = strictBody(body, PROMO_FIELDS);
    const code = str(b.code).trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code))
      throw new BadRequestException("code: A-Z, 0-9, _ - (3-32)");
    const hasPct = b.percentOff != null;
    const hasAmt = b.amountOff != null;
    if (hasPct === hasAmt)
      throw new BadRequestException("Aynan bittasi: percentOff yoki amountOff");
    if (
      hasPct &&
      !(
        Number.isInteger(b.percentOff) &&
        (b.percentOff as number) >= 1 &&
        (b.percentOff as number) <= 100
      )
    )
      throw new BadRequestException("percentOff: 1..100 butun");
    if (hasAmt && !(Number.isInteger(b.amountOff) && (b.amountOff as number) > 0))
      throw new BadRequestException("amountOff: musbat butun");
    if (b.maxUses != null && !(Number.isInteger(b.maxUses) && (b.maxUses as number) > 0))
      throw new BadRequestException("maxUses: musbat butun");
    if (await this.prisma.pricingPromo.findUnique({ where: { code } }))
      throw new ConflictException("Bunday promo mavjud");
    return this.prisma.pricingPromo.create({
      data: {
        code,
        percentOff: (b.percentOff ?? null) as number | null,
        amountOff: (b.amountOff ?? null) as number | null,
        planCode: b.planCode == null ? null : str(b.planCode),
        expiresAt: optDate(b.expiresAt, "expiresAt"),
        maxUses: (b.maxUses ?? null) as number | null,
      },
    });
  }

  listPromos() {
    return this.prisma.pricingPromo.findMany({ orderBy: { createdAt: "desc" } });
  }

  // ---------- foydalanuvchi ----------
  /** Faqat sotuvdagi (active, oynada) tariflar; ichki maydonlar (status/maxPerUser) chiqmaydi. */
  async publicPlans(now = new Date()) {
    const rows = await this.prisma.pricingPlan.findMany({ where: { status: "active" } });
    return rows
      .filter((p) => isPurchasable(p, now, 0).ok)
      .map((p) => ({
        code: p.code,
        kind: p.kind,
        name: p.name,
        description: p.description,
        amount: p.amount,
        durationDays: p.durationDays,
        tier: p.tier,
      }));
  }

  /** Narx taklifi (hech narsa yozmaydi). Yaroqsiz promo jimgina e'tiborsiz emas — aniq xabar. */
  async quoteFor(
    userId: string,
    code: string,
    promoCode?: unknown,
    now = new Date(),
    strictPromo = false,
  ) {
    const plan = await this.prisma.pricingPlan.findUnique({ where: { code } });
    if (!plan) throw new NotFoundException("Tarif topilmadi");
    // pending ham sanaladi: ko'p so'rov yuborib maxPerUser'ni aylanib o'tib bo'lmasin
    const bought = await this.prisma.paymentRequest.count({
      where: { userId, planCode: plan.code, status: { in: ["pending", "approved"] } },
    });
    const p = isPurchasable(plan, now, plan.maxPerUser != null ? bought : 0);
    if (!p.ok) throw new BadRequestException(`Tarif sotuvda emas: ${p.reason}`);
    const promos: Promo[] = [];
    let promoNote: string | null = null;
    if (promoCode != null && promoCode !== "") {
      const pc = str(promoCode).trim().toUpperCase();
      const pr = await this.prisma.pricingPromo.findUnique({ where: { code: pc } });
      const bad =
        !pr ||
        !pr.active ||
        (pr.expiresAt && pr.expiresAt <= now) ||
        (pr.maxUses != null && pr.usedCount >= pr.maxUses) ||
        (pr.planCode && pr.planCode !== plan.code);
      if (bad && strictPromo) throw new BadRequestException("Promo kod yaroqsiz");
      if (bad) promoNote = "Promo kod yaroqsiz";
      else promos.push({ code: pr.code, percentOff: pr.percentOff, amountOff: pr.amountOff });
    }
    return {
      plan: plan.code,
      ...quote(plan, promos),
      promoNote,
      durationDays: plan.durationDays,
      tier: plan.tier,
    };
  }

  /**
   * Promo ishlatilishini band qiladi (checkout paytida). SQLite tranzaksiyasi ketma-ket bajariladi,
   * shuning uchun tekshiruv + increment bo'linmas. Limit tugagan bo'lsa false.
   */
  async reservePromo(code: string, now = new Date()): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const pr = await tx.pricingPromo.findUnique({ where: { code } });
      if (!pr || !pr.active || (pr.expiresAt && pr.expiresAt <= now)) return false;
      if (pr.maxUses != null && pr.usedCount >= pr.maxUses) return false;
      await tx.pricingPromo.update({ where: { code }, data: { usedCount: { increment: 1 } } });
      return true;
    });
  }

  /** To'lov rad etilganda promo'ni qaytaradi (0 dan pastga tushmaydi). */
  async releasePromo(code: string): Promise<void> {
    await this.prisma.pricingPromo.updateMany({
      where: { code, usedCount: { gt: 0 } },
      data: { usedCount: { decrement: 1 } },
    });
  }
}
