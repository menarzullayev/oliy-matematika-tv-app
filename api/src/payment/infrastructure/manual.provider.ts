import { Injectable } from "@nestjs/common";
import type {
  InitiatePaymentInput,
  InitiatePaymentResult,
  PaymentInstructions,
  PaymentProvider,
} from "../application/payment-provider.port";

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
