import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { PrizeService } from "../application/prize.service";

@Controller()
export class PrizeController {
  constructor(private readonly prize: PrizeService) {}

  /** Joriy hafta mukofot-reytingi (aralash ball) + user o'rni + mukofotlar. */
  @UseGuards(JwtGuard)
  @Get("leaderboard/weekly-prize")
  weekly(@Req() req: { user: { sub: string } }) {
    return this.prize.currentWeek(req.user.sub);
  }

  // ─────────────── Admin: g'oliblar + payout nazorati ───────────────
  @UseGuards(JwtGuard, RolesGuard)
  @Roles("admin", "superadmin")
  @Get("admin/weekly-winners")
  winners() {
    return this.prize.adminWinners();
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles("admin", "superadmin")
  @Post("admin/weekly-winners/:id/mark")
  mark(@Param("id") id: string, @Body() b: { status: "paid" | "rejected"; note?: string }) {
    return this.prize.markWinner(id, b.status, b.note);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles("admin", "superadmin")
  @Get("admin/prize-settings")
  getSettings() {
    return this.prize.settings();
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles("admin", "superadmin")
  @Patch("admin/prize-settings")
  updateSettings(@Body() dto: Parameters<PrizeService["updateSettings"]>[0]) {
    return this.prize.updateSettings(dto);
  }
}
