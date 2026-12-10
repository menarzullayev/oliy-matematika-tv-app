import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { SimulatorService } from "../application/simulator.service";

@UseGuards(JwtGuard)
@Controller()
export class SimulatorController {
  constructor(private readonly simulator: SimulatorService) {}

  @Get("simulators")
  list(@Query("lang") lang = "uz", @Query("mode") mode = "sim") {
    return this.simulator.list(lang, mode);
  }

  @Get("simulators/:id")
  get(@Param("id") id: string, @Query("lang") lang = "uz") {
    return this.simulator.getSimulator(id, lang);
  }

  @Post("simulator-attempts/start")
  start(@Req() req: { user: { sub: string } }, @Body() b: { simulatorId: string; lang?: string }) {
    return this.simulator.startAttempt(req.user.sub, b.simulatorId, b.lang ?? "uz");
  }

  @Post("simulator-attempts/:id/choice")
  choice(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Body() b: { situationId: string; choiceId: string; lang?: string },
  ) {
    return this.simulator.choose(req.user.sub, id, b.situationId, b.choiceId, b.lang ?? "uz");
  }

  @Post("simulator-attempts/:id/finish")
  finish(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Query("lang") lang = "uz",
  ) {
    return this.simulator.finish(req.user.sub, id, lang);
  }

  @Get("simulator-attempts/:id/result")
  result(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Query("lang") lang = "uz",
  ) {
    return this.simulator.result(req.user.sub, id, lang);
  }

  @Get("simulator-attempts")
  mine(@Req() req: { user: { sub: string } }, @Query("lang") lang = "uz") {
    return this.simulator.myAttempts(req.user.sub, lang);
  }
}
