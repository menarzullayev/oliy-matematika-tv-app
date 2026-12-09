import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../auth/jwt.guard";
import { TestsService } from "./tests.service";
import { RaschService } from "../rasch/application/rasch.service";

@UseGuards(JwtGuard)
@Controller()
export class TestsController {
  constructor(
    private readonly tests: TestsService,
    private readonly rasch: RaschService,
  ) {}

  @Get("tests")
  list(@Query("lang") lang = "uz") {
    return this.tests.list(lang);
  }

  @Get("test-collections")
  listCollections(@Query("lang") lang = "uz") {
    return this.tests.listCollections(lang);
  }

  @Get("test-collections/:id")
  getCollection(@Param("id") id: string, @Query("lang") lang = "uz") {
    return this.tests.getCollection(id, lang);
  }

  @Get("tests/:id")
  get(@Req() req: { user: { sub: string } }, @Param("id") id: string, @Query("lang") lang = "uz") {
    return this.tests.getTest(req.user.sub, id, lang);
  }

  @Post("attempts/start")
  start(
    @Req() req: { user: { sub: string } },
    @Body() b: { testId: string; lang?: string; mode?: string },
  ) {
    return this.tests.startAttempt(req.user.sub, b.testId, b.lang ?? "uz", b.mode);
  }

  @Get("attempts/active")
  active(@Req() req: { user: { sub: string } }, @Query("lang") lang = "uz") {
    return this.tests.activeAttempt(req.user.sub, lang);
  }

  @Post("attempts/:id/answer")
  answer(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Body() b: { questionId: string; optionId: string; lang?: string },
  ) {
    return this.tests.answer(req.user.sub, id, b.questionId, b.optionId, b.lang ?? "uz");
  }

  @Post("attempts/:id/finish")
  finish(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.tests.finish(req.user.sub, id);
  }

  /** [REQ-002] Rasch ball + oddiy tilda tushuntirish (faqat o'z urinishi). */
  @Get("attempts/:id/rasch")
  raschResult(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.rasch.forAttempt(req.user.sub, id);
  }

  @Get("attempts/:id/result")
  result(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.tests.result(req.user.sub, id);
  }

  @Post("attempts/:id/share")
  share(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Query("lang") lang = "uz",
  ) {
    return this.tests.shareResult(req.user.sub, id, lang);
  }

  @Get("attempts/:id/review")
  review(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Query("lang") lang = "uz",
  ) {
    return this.tests.reviewAttempt(req.user.sub, id, lang);
  }

  @Get("attempts")
  mine(@Req() req: { user: { sub: string } }) {
    return this.tests.myAttempts(req.user.sub);
  }
}
