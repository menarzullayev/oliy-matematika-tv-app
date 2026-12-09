import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { RolesGuard } from "../auth/roles.guard";
import { BrandService } from "./brand.service";
import { BrandController, BrandAdminController } from "./brand.controller";

@Module({
  imports: [
    JwtModule.register({ secret: process.env.JWT_SECRET || "dev-insecure-secret-change-me" }),
  ],
  providers: [BrandService, JwtGuard, RolesGuard],
  controllers: [BrandController, BrandAdminController],
})
export class BrandModule {}
