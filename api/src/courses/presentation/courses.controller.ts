import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { CoursesService } from "../application/courses.service";

@UseGuards(JwtGuard)
@Controller()
export class CoursesController {
  constructor(private readonly courses: CoursesService) {}

  @Get("courses")
  list(@Req() req: { user: { sub: string } }, @Query("lang") lang = "uz") {
    return this.courses.list(req.user.sub, lang);
  }

  @Get("courses/me/progress")
  progress(@Req() req: { user: { sub: string } }) {
    return this.courses.myProgress(req.user.sub);
  }

  @Get("courses/:id")
  get(@Req() req: { user: { sub: string } }, @Param("id") id: string, @Query("lang") lang = "uz") {
    return this.courses.getCourse(req.user.sub, id, lang);
  }

  @Get("lessons/:id")
  lesson(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Query("lang") lang = "uz",
  ) {
    return this.courses.getLesson(req.user.sub, id, lang);
  }

  @Post("lesson-attempts/start")
  start(@Req() req: { user: { sub: string } }, @Body() b: { lessonId: string }) {
    return this.courses.startAttempt(req.user.sub, b.lessonId);
  }

  @Post("lesson-attempts/:id/complete")
  complete(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.courses.complete(req.user.sub, id);
  }
}
