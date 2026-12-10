import { Controller, Get, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { AnalyticsService } from "../application/analytics.service";

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin")
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /** KPI dashboard (read-only): foydalanuvchi/premium/urinish/to'lov/daromad/modul-usage. */
  @Get("analytics")
  overview() {
    return this.analytics.overview();
  }
}
