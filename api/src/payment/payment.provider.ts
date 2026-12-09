/**
 * To'lov provayderi abstraksiyasi [ADR-0020].
 * Hozir `ManualProvider` (P2P — karta+chek, admin tasdiqlaydi); keyin
 * `PaymeProvider`/`ClickProvider` shu token ostida almashtiriladi — kod o'zgarmaydi.
 */
import { Injectable } from "@nestjs/common";

export interface PaymentInstructions {
  method: string; // p2p | payme | click ...
  cardNumber?: string;
  cardHolder?: string;
  instructions?: string;
  amount: number; // so'm
}

export interface InitiatePaymentInput {
  userId: string;
  tier: string;
  amount: number;
}

export interface InitiatePaymentResult {
  method: string;
  /** P2P uchun karta+summa; gateway uchun keyin `redirectUrl` bo'lishi mumkin. */
  instructions: PaymentInstructions;
  /** true → foydalanuvchi chek yuklashi kutiladi (manual). */
  awaitingReceipt: boolean;
}

export interface PaymentProvider {
  /** Provayder identifikatori (p2p | payme | click ...). */
  readonly method: string;
  /** To'lovni boshlaydi — foydalanuvchiga ko'rsatiladigan ko'rsatmalarni qaytaradi. */
  initiate(input: InitiatePaymentInput, settings: PaymentInstructions): InitiatePaymentResult;
}

/** Nest DI token'i — gateway keyin shu token ostida almashtiriladi. */
export const PAYMENT_PROVIDER = Symbol("PAYMENT_PROVIDER");

/**
 * P2P qo'lda provayder: karta raqami + summa ko'rsatiladi, foydalanuvchi chek yuklaydi,
 * admin tasdiqlaydi → obuna faollashadi [ADR-0020].
 */
@Injectable()
export class ManualProvider implements PaymentProvider {
  readonly method = "p2p";

  initiate(input: InitiatePaymentInput, settings: PaymentInstructions): InitiatePaymentResult {
    return {
      method: this.method,
      instructions: {
        method: this.method,
        cardNumber: settings.cardNumber,
        cardHolder: settings.cardHolder,
        instructions: settings.instructions,
        amount: input.amount,
      },
      awaitingReceipt: true,
    };
  }
}
