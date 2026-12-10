import { Controller, Get, Post, Query, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { PracticeService } from "../application/practice.service";

@UseGuards(JwtGuard)
@Controller("practice")
export class PracticeController {
  constructor(private readonly practice: PracticeService) {}

  @Get("summary")
  summary(@Req() req: { user: { sub: string } }) {
    return this.practice.summary(req.user.sub);
  }

  @Get("mistakes")
  mistakes(@Req() req: { user: { sub: string } }, @Query("lang") lang = "uz") {
    return this.practice.mistakes(req.user.sub, lang);
  }

  @Post("mistakes/start")
  startMistakes(@Req() req: { user: { sub: string } }, @Query("lang") lang = "uz") {
    return this.practice.startMistakes(req.user.sub, lang);
  }

  @Post("review/start")
  startReview(@Req() req: { user: { sub: string } }, @Query("lang") lang = "uz") {
    return this.practice.startReview(req.user.sub, lang);
  }
}
