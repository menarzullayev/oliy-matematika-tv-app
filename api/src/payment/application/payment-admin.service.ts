import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { computeExpiry } from "../domain/subscription";
import { extendExpiry } from "../../shared/domain/entitlements";
import { PRICING_PORT, type PricingPort } from "./pricing.port";
import { PAYMENT_REPOSITORY, type PaymentRepository } from "./payment.repository";
import { RECEIPT_STORE, type ReceiptStore } from "./receipt-store.port";
import { detectImage } from "../../shared/domain/image";

interface ReviewDto {
  status: "approved" | "rejected";
  note?: string;
}

interface SettingsDto {
  cardNumber?: string;
  cardHolder?: string;
  instructions?: string;
  priceStandart?: number;
  pricePro?: number;
}

@Injectable()
export class PaymentAdminService {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly repo: PaymentRepository,
    @Inject(PRICING_PORT) private readonly pricing: PricingPort,
    @Inject(RECEIPT_STORE) private readonly receipts: ReceiptStore,
  ) {}

  /** Barcha to'lov so'rovlari (filtr: status). */
  async listRequests(status?: string) {
    const rows = await this.repo.listRequests(status);
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user.fullName,
      username: r.user.username,
      tier: r.tier,
      amount: r.amount,
      method: r.method,
      status: r.status,
      note: r.note,
      hasReceipt: !!r.receiptStorageKey,
      createdAt: r.createdAt,
      reviewedAt: r.reviewedAt,
      reviewedBy: r.reviewedBy,
    }));
  }

  /** Yuklangan chek. Tur faqat baytlardan aniqlanadi; rasm bo'lmasa oddiy ikkilik fayl. */
  async receipt(id: string): Promise<{ id: string; mime: string; data: Buffer }> {
    const request = await this.repo.findRequest(id);
    if (!request) throw new NotFoundException("To'lov so'rovi topilmadi");
    const key = request.receiptStorageKey;
    const data = key ? await this.receipts.get(key) : null;
    if (!data) throw new NotFoundException("Chek yuklanmagan");
    return { id: request.id, mime: detectImage(data) ?? "application/octet-stream", data };
  }

  /**
   * To'lov so'rovini tasdiqlaydi/rad etadi.
   * approve → obuna yaratadi/uzaytiradi (mavjud faolni uzaytiradi) + user.isPremium=true.
   */
  async review(id: string, reviewerId: string, dto: ReviewDto) {
    if (dto.status !== "approved" && dto.status !== "rejected") {
      throw new BadRequestException("status: approved | rejected bo'lishi kerak");
    }
    // The status read here only gives an early answer; the conditional flip below is the guard.
    const request = await this.repo.findRequest(id);
    if (!request) throw new NotFoundException("To'lov so'rovi topilmadi");
    if (request.status !== "pending") {
      throw new BadRequestException("So'rov allaqachon ko'rib chiqilgan");
    }

    const decision = {
      status: dto.status,
      note: dto.note ?? null,
      reviewedBy: reviewerId,
      reviewedAt: new Date(),
    };

    if (dto.status !== "approved") {
      const flipped = await this.repo.flipPending(id, decision);
      if (flipped.count !== 1) throw new BadRequestException("So'rov allaqachon ko'rib chiqilgan");
      // P4: the flip and the promo release are separate writes; a crash between them leaves the promo consumed.
      if (request.promoCode) await this.pricing.releasePromo(request.promoCode); // rad etilgan to'lov promo'ni egallamaydi
      return { id, status: dto.status };
    }

    // Tasdiqlash: holat, obuna va isPremium bitta tranzaksiyada (xato bo'lsa so'rov pending qoladi).
    const { tier, planCode, durationDays } = request;
    const sub = await this.repo.approvePending(id, decision, {
      userId: request.userId,
      tier,
      // Narx dvigateli so'rovi: muddat so'rov paytidagi SNAPSHOT'dan (tarif keyin o'zgarsa ham).
      expiry: (current, now) =>
        planCode && durationDays
          ? extendExpiry(current, now, durationDays)
          : new Date(computeExpiry(tier, now.getTime(), current?.getTime() ?? null)),
    });
    if (!sub) throw new BadRequestException("So'rov allaqachon ko'rib chiqilgan");

    return {
      id,
      status: dto.status,
      subscriptionId: sub.id,
      tier,
      expiresAt: sub.expiresAt,
    };
  }

  /** To'lov sozlamalari (karta+summa) — bo'lmasa default qatorni yaratadi. */
  async getSettings() {
    const s = await this.repo.getSettings();
    return {
      cardNumber: s.cardNumber,
      cardHolder: s.cardHolder,
      instructions: s.instructions,
      priceStandart: s.priceStandart,
      pricePro: s.pricePro,
      updatedAt: s.updatedAt,
    };
  }

  /** Sozlamani yangilaydi. */
  async updateSettings(dto: SettingsDto) {
    const s = await this.repo.upsertSettings({
      create: {
        id: "singleton",
        cardNumber: dto.cardNumber ?? "",
        cardHolder: dto.cardHolder ?? "",
        instructions: dto.instructions ?? "",
        priceStandart: dto.priceStandart ?? 0,
        pricePro: dto.pricePro ?? 0,
      },
      update: {
        cardNumber: dto.cardNumber ?? undefined,
        cardHolder: dto.cardHolder ?? undefined,
        instructions: dto.instructions ?? undefined,
        priceStandart: dto.priceStandart ?? undefined,
        pricePro: dto.pricePro ?? undefined,
      },
    });
    return {
      cardNumber: s.cardNumber,
      cardHolder: s.cardHolder,
      instructions: s.instructions,
      priceStandart: s.priceStandart,
      pricePro: s.pricePro,
      updatedAt: s.updatedAt,
    };
  }
}
