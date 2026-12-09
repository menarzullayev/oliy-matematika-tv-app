import { Body, Controller, Get, Param, Patch, Query, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/jwt.guard";
import { RolesGuard } from "../../auth/roles.guard";
import { Roles } from "../../auth/roles.decorator";
import { reviewDto, settingsDto, parseDto } from "./payment.dto";
import { PaymentAdminService } from "../application/payment-admin.service";

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin")
export class PaymentAdminController {
  constructor(private readonly admin: PaymentAdminService) {}

  @Get("payment-requests")
  listRequests(@Query("status") status?: string) {
    return this.admin.listRequests(status);
  }

  @Patch("payment-requests/:id")
  review(@Req() req: { user: { sub: string } }, @Param("id") id: string, @Body() body: unknown) {
    return this.admin.review(id, req.user.sub, parseDto(reviewDto, body));
  }

  @Get("payment-settings")
  getSettings() {
    return this.admin.getSettings();
  }

  @Patch("payment-settings")
  updateSettings(@Body() body: unknown) {
    return this.admin.updateSettings(parseDto(settingsDto, body));
  }
}
