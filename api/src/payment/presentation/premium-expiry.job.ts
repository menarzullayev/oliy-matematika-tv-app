import { Injectable } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PaymentService } from "../application/payment.service";

/** Hourly trigger for the premium expiry reconcile (the logic lives in PaymentService). */
@Injectable()
export class PremiumExpiryJob {
  constructor(private readonly payments: PaymentService) {}

  @Cron(CronExpression.EVERY_HOUR, { name: "premium-expiry-reconcile" })
  run(): Promise<{ expiredSubs: number; clearedUsers: number }> {
    return this.payments.reconcileExpiredPremium();
  }
}
