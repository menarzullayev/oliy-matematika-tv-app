import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { RolesGuard } from "../auth/roles.guard";
import { STORAGE_PROVIDER } from "../storage/storage.provider";
import { LocalStorageProvider } from "../storage/local-storage.provider";
import { PAYMENT_PROVIDER, ManualProvider } from "./payment.provider";
import { PaymentService } from "./payment.service";
import { PaymentAdminService } from "./payment-admin.service";
import { PaymentController } from "./payment.controller";
import { PricingModule } from "../pricing/pricing.module";
import { PaymentAdminController } from "./payment-admin.controller";

@Module({
  imports: [
    PricingModule,
    JwtModule.register({ secret: process.env.JWT_SECRET || "dev-insecure-secret-change-me" }),
  ],
  providers: [
    PaymentService,
    PaymentAdminService,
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
