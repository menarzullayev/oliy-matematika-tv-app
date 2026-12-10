import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { BrandService } from "../application/brand.service";

@UseGuards(JwtGuard)
@Controller("brand")
export class BrandController {
  constructor(private readonly svc: BrandService) {}

  @Get("official")
  official() {
    return this.svc.officialList();
  }

  @Get("verify")
  verify(@Query("handle") handle?: string) {
    return this.svc.verify(handle);
  }
}

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin/brand")
export class BrandAdminController {
  constructor(private readonly svc: BrandService) {}

  @Get("assets")
  list() {
    return this.svc.adminList();
  }

  @Post("assets")
  create(@Body() b: unknown) {
    return this.svc.create(b);
  }

  @Patch("assets/:id")
  setActive(@Param("id") id: string, @Body() b: unknown) {
    return this.svc.setActive(id, b);
  }
}
