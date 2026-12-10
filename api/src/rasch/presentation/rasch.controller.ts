import { Controller, Get, Param, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RaschService } from "../application/rasch.service";

@UseGuards(JwtGuard)
@Controller()
export class RaschController {
  constructor(private readonly rasch: RaschService) {}

  /** [REQ-002] Rasch ball + oddiy tilda tushuntirish (faqat o'z urinishi). */
  @Get("attempts/:id/rasch")
  raschResult(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.rasch.forAttempt(req.user.sub, id);
  }
}
