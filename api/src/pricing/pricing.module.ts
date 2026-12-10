import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { jwtSecret } from "../common/jwt-secret";
import { PricingService } from "./application/pricing.service";
import { PRICING_REPOSITORY } from "./application/pricing.repository";
import { PrismaPricingRepository } from "./infrastructure/prisma-pricing.repository";
import { PricingController, PricingAdminController } from "./presentation/pricing.controller";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    PricingService,
    { provide: PRICING_REPOSITORY, useClass: PrismaPricingRepository },
    JwtGuard,
    RolesGuard,
  ],
  controllers: [PricingController, PricingAdminController],
  exports: [PricingService],
})
export class PricingModule {}
