import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { LiveService } from "../application/live.service";
import { DuelService } from "../application/duel.service";

@UseGuards(JwtGuard)
@Controller()
export class LiveController {
  constructor(
    private readonly live: LiveService,
    private readonly duel: DuelService,
  ) {}

  // ─────────────── Live ───────────────
  @Get("live-tests")
  list(@Query("lang") lang = "uz") {
    return this.live.list(lang);
  }

  @Get("live-tests/:id")
  get(@Param("id") id: string, @Query("lang") lang = "uz") {
    return this.live.getLiveTest(id, lang);
  }

  @Post("live-tests/:id/join")
  join(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.live.join(req.user.sub, id);
  }

  @Get("live-tests/:id/leaderboard")
  leaderboard(@Param("id") id: string) {
    return this.live.leaderboardByTest(id);
  }

  @Get("live-sessions/:id/leaderboard")
  sessionLeaderboard(@Param("id") id: string) {
    return this.live.leaderboard(id);
  }

  // ─────────────── Duel ───────────────
  @Post("duels")
  startDuel(
    @Req() req: { user: { sub: string } },
    @Body() b: { liveTestId?: string; lang?: string },
  ) {
    // [P3] opponentId QABUL QILINMAYDI — real 1v1 faqat queue orqali (ikki tomon rozi).
    return this.duel.start(req.user.sub, {
      liveTestId: b?.liveTestId,
      lang: b?.lang ?? "uz",
    });
  }

  @Post("duels/:id/answer")
  duelAnswer(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Body() b: { questionId: string; optionId?: string; optionIds?: string[] },
  ) {
    return this.duel.answer(req.user.sub, id, b.questionId, b.optionIds ?? b.optionId!);
  }

  @Post("duels/:id/finish")
  duelFinish(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.duel.finish(req.user.sub, id);
  }

  @Get("duels/:id/result")
  duelResult(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.duel.result(req.user.sub, id);
  }

  // [P20] Duel tarixi + win-rate (retention)
  @Get("duels")
  myDuels(@Req() req: { user: { sub: string } }) {
    return this.duel.myDuels(req.user.sub);
  }

  // ─────────────── Duel matchmaking (real raqib navbati) ───────────────
  @Post("duels/queue")
  joinDuelQueue(@Req() req: { user: { sub: string } }, @Body() b: { lang?: string }) {
    return this.duel.joinQueue(req.user.sub, b?.lang ?? "uz");
  }

  @Get("duels/queue/status")
  duelQueueStatus(@Req() req: { user: { sub: string } }, @Query("lang") lang = "uz") {
    return this.duel.queueStatus(req.user.sub, lang);
  }

  @Delete("duels/queue")
  leaveDuelQueue(@Req() req: { user: { sub: string } }) {
    return this.duel.leaveQueue(req.user.sub);
  }
}
