import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { STORAGE_PROVIDER } from "../storage/storage.provider";
import { LocalStorageProvider } from "../storage/local-storage.provider";
import { PricingModule } from "../pricing/pricing.module";
import { PricingService } from "../pricing/application/pricing.service";
import { jwtSecret } from "../common/jwt-secret";
import { PAYMENT_PROVIDER } from "./application/payment-provider.port";
import { PAYMENT_REPOSITORY } from "./application/payment.repository";
import { PRICING_PORT } from "./application/pricing.port";
import { RECEIPT_STORE } from "./application/receipt-store.port";
import { PaymentService } from "./application/payment.service";
import { PaymentAdminService } from "./application/payment-admin.service";
import { ManualProvider } from "./infrastructure/manual.provider";
import { PrismaPaymentRepository } from "./infrastructure/prisma-payment.repository";
import { StorageReceiptStore } from "./infrastructure/storage-receipt-store";
import { PaymentController } from "./presentation/payment.controller";
import { PaymentAdminController } from "./presentation/payment-admin.controller";
import { PremiumExpiryJob } from "./presentation/premium-expiry.job";

@Module({
  imports: [PricingModule, JwtModule.register({ secret: jwtSecret() })],
  providers: [
    PaymentService,
    PaymentAdminService,
    PremiumExpiryJob,
    { provide: PAYMENT_REPOSITORY, useClass: PrismaPaymentRepository },
    { provide: RECEIPT_STORE, useClass: StorageReceiptStore },
    { provide: PRICING_PORT, useExisting: PricingService },
    // StorageProvider — chek rasmlari (M5 bilan bir xil token) [ADR-0027].
    { provide: STORAGE_PROVIDER, useClass: LocalStorageProvider },
    // PaymentProvider — hozir P2P Manual; gateway keyin shu token ostida almashadi [ADR-0020].
    { provide: PAYMENT_PROVIDER, useClass: ManualProvider },
    JwtGuard,
    RolesGuard,
  ],
  controllers: [PaymentController, PaymentAdminController],
})
export class PaymentModule {}
