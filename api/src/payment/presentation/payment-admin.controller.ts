import { Body, Controller, Get, Param, Patch, Query, Req, Res, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { reviewDto, settingsDto, parseDto } from "./payment.dto";
import { PaymentAdminService } from "../application/payment-admin.service";

interface FileResponse {
  setHeader(name: string, value: string): void;
  end(data: Buffer): void;
}

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin")
export class PaymentAdminController {
  constructor(private readonly admin: PaymentAdminService) {}

  @Get("payment-requests")
  listRequests(@Query("status") status?: string) {
    return this.admin.listRequests(status);
  }

  /** Uploaded bytes are untrusted: they are never shown as a page, only downloaded or drawn in an <img>. */
  @Get("payment-requests/:id/receipt")
  async receipt(@Param("id") id: string, @Res() res: FileResponse) {
    const receipt = await this.admin.receipt(id);
    res.setHeader("Content-Type", receipt.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `attachment; filename="receipt-${receipt.id}"`);
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Cache-Control", "private, no-store");
    res.end(receipt.data);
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
