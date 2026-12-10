import { Body, Controller, Get, Param, Patch, Post, Put, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { PricingService } from "../application/pricing.service";

/** Foydalanuvchi: sotuvdagi tariflar va narx taklifi. */
@UseGuards(JwtGuard)
@Controller("pricing")
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get("plans")
  plans() {
    return this.pricing.publicPlans();
  }

  @Post("plans/:code/quote")
  quote(
    @Req() req: { user: { sub: string } },
    @Param("code") code: string,
    @Body() b: { promoCode?: unknown },
  ) {
    return this.pricing.quoteFor(req.user.sub, code, b?.promoCode);
  }
}

/** Admin: tarif va promo boshqaruvi (RBAC + qat'iy body whitelist). */
@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin/pricing")
export class PricingAdminController {
  constructor(private readonly pricing: PricingService) {}

  @Get("plans")
  list() {
    return this.pricing.listPlans();
  }

  @Post("plans")
  create(@Body() b: unknown) {
    return this.pricing.createPlan(b);
  }

  @Put("plans/:code")
  update(@Param("code") code: string, @Body() b: unknown) {
    return this.pricing.updatePlan(code, b);
  }

  @Patch("plans/:code/status")
  status(@Param("code") code: string, @Body() b: unknown) {
    return this.pricing.setStatus(code, b);
  }

  @Get("promos")
  promos() {
    return this.pricing.listPromos();
  }

  @Post("promos")
  createPromo(@Body() b: unknown) {
    return this.pricing.createPromo(b);
  }
}
