import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { UserService } from "../application/user.service";
import { EngagementService } from "../application/engagement.service";
import { ReengageService } from "../application/reengage.service";
import { PathService } from "../application/path.service";
import { GroupService } from "../application/group.service";

/** Express Response'ning bizga kerak minimal qismi (rasm binary uzatish). */
interface ImgResponseLike {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(data?: Buffer): void;
}

@UseGuards(JwtGuard)
@Controller()
export class UserController {
  constructor(
    private readonly users: UserService,
    private readonly engagement: EngagementService,
    private readonly reengage: ReengageService,
    private readonly path: PathService,
    private readonly groups: GroupService,
  ) {}

  /**
   * Profil surati proxy — leaderboard'дагi BOSHQA foydalanuvchilar avatarlari uchun.
   * 200 + rasm baytlari yoki 404 (surat yo'q/maxfiy — frontend initials fallback).
   */
  @Get("users/:id/avatar")
  async avatar(@Param("id") id: string, @Res({ passthrough: false }) res: ImgResponseLike) {
    const img = await this.users.avatar(id);
    if (!img) {
      res.statusCode = 404;
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.end();
      return;
    }
    res.setHeader("Content-Type", img.mime);
    res.setHeader("Cache-Control", "private, max-age=21600");
    res.end(img.data);
  }

  @Get("user/referral")
  referral(@Req() req: { user: { sub: string } }) {
    return this.users.referral(req.user.sub);
  }

  @Get("user/stats")
  stats(@Req() req: { user: { sub: string } }) {
    return this.users.stats(req.user.sub);
  }

  @Get("user/daily-challenge")
  dailyChallenge(@Req() req: { user: { sub: string } }) {
    return this.users.dailyChallenge(req.user.sub);
  }

  // ─────────────── [№22/25] Jamoa va liga ───────────────
  @Get("groups/me")
  myGroup(@Req() req: { user: { sub: string } }) {
    return this.groups.myGroup(req.user.sub);
  }

  @Get("groups/leaderboard")
  groupLeaderboard() {
    return this.groups.leaderboard();
  }

  @Post("groups")
  createGroup(@Req() req: { user: { sub: string } }, @Body() b: { name: string }) {
    return this.groups.create(req.user.sub, b.name);
  }

  @Post("groups/join")
  joinGroup(@Req() req: { user: { sub: string } }, @Body() b: { code: string }) {
    return this.groups.join(req.user.sub, b.code);
  }

  @Post("groups/:id/leave")
  leaveGroup(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.groups.leave(req.user.sub, id);
  }

  // [№17] Tayyorgarlik yo'li
  @Get("user/path")
  getPath(
    @Req() req: { user: { sub: string } },
    @Query("lang") lang = "uz",
    @Query("moduleId") moduleId?: string,
  ) {
    return this.path.path(req.user.sub, lang, moduleId);
  }

  // [№14] Bildirishnoma sozlamasi (opt-out)
  @Get("user/notify")
  getNotify(@Req() req: { user: { sub: string } }) {
    return this.reengage.getOptOut(req.user.sub);
  }

  @Patch("user/notify")
  setNotify(@Req() req: { user: { sub: string } }, @Body() b: { optOut: boolean }) {
    return this.reengage.setOptOut(req.user.sub, !!b.optOut);
  }

  // ─────────────── [№15/20/23] Questlar, freeze, kalendar ───────────────
  @Get("user/quests")
  quests(@Req() req: { user: { sub: string } }) {
    return this.engagement.quests(req.user.sub);
  }

  @Post("user/quests/claim")
  claimQuests(@Req() req: { user: { sub: string } }) {
    return this.engagement.claimQuests(req.user.sub);
  }

  @Get("user/freeze")
  freezeStatus(@Req() req: { user: { sub: string } }) {
    return this.engagement.freezeStatus(req.user.sub);
  }

  @Post("user/freeze/use")
  useFreeze(@Req() req: { user: { sub: string } }) {
    return this.engagement.useFreeze(req.user.sub);
  }

  @Get("user/calendar")
  calendar(@Req() req: { user: { sub: string } }) {
    return this.engagement.calendar(req.user.sub);
  }

  @Get("announcements")
  announcements(@Query("lang") lang = "uz") {
    return this.users.announcements(lang);
  }

  @Get("user/count")
  async userCount() {
    return { count: await this.users.userCount() };
  }

  @Get("user/readiness")
  readiness(@Req() req: { user: { sub: string } }) {
    return this.users.readiness(req.user.sub);
  }

  @Get("user/weak-topics")
  weakTopics(@Req() req: { user: { sub: string } }, @Query("lang") lang = "uz") {
    return this.users.weakTopics(req.user.sub, lang);
  }

  @Get("user/exam-date")
  examDate(@Req() req: { user: { sub: string } }) {
    return this.users.examDate(req.user.sub);
  }

  @Patch("user/exam-date")
  setExamDate(@Req() req: { user: { sub: string } }, @Body() body: { date?: string | null }) {
    return this.users.setExamDate(req.user.sub, body?.date ?? null);
  }

  /**
   * Referral qayd etish — bot `/start ref_<id>` deep-link'дан kelgan `code` (startParam).
   * Eslatma: bot start-param'ni webapp'ga `startapp`/`start` orqali uzatadi;
   * webapp bu endpoint'ni chaqiradi (JWT bilan). Minimal: `{ code }`.
   */
  @Post("referral/claim")
  claim(@Req() req: { user: { sub: string } }, @Body() body: { code?: string }) {
    return this.users.claim(req.user.sub, body?.code ?? "");
  }

  @Get("leaderboard")
  leaderboard(@Query("period") period?: string) {
    const p = period === "week" ? "week" : "all";
    return this.users.leaderboard(p);
  }

  /** Joriy foydalanuvchining aniq o'rni — top-N kesishidan mustaqil. */
  @Get("user/rank")
  async myRank(@Req() req: { user: { sub: string } }, @Query("period") period?: string) {
    const p = period === "week" ? "week" : "all";
    return { rank: await this.users.myRank(req.user.sub, p) };
  }
}
