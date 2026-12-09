import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { RolesGuard } from "../auth/roles.guard";
import { PricingService } from "./pricing.service";
import { PricingController, PricingAdminController } from "./pricing.controller";

@Module({
  imports: [
    JwtModule.register({ secret: process.env.JWT_SECRET || "dev-insecure-secret-change-me" }),
  ],
  providers: [PricingService, JwtGuard, RolesGuard],
  controllers: [PricingController, PricingAdminController],
  exports: [PricingService],
})
export class PricingModule {}
