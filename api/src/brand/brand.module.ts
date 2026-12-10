import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { BrandService } from "./application/brand.service";
import { BRAND_REPOSITORY } from "./application/brand.repository";
import { PrismaBrandRepository } from "./infrastructure/prisma-brand.repository";
import { BrandController, BrandAdminController } from "./presentation/brand.controller";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    BrandService,
    { provide: BRAND_REPOSITORY, useClass: PrismaBrandRepository },
    JwtGuard,
    RolesGuard,
  ],
  controllers: [BrandController, BrandAdminController],
})
export class BrandModule {}
