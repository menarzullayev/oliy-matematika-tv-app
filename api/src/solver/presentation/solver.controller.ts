import { Body, Controller, Post, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { SolverService } from "../application/solver.service";

@UseGuards(JwtGuard)
@Controller("solver")
export class SolverController {
  constructor(private readonly solver: SolverService) {}

  /** [REQ-001] Rasm → bosqichma-bosqich yechim. Tana: { imageBase64, lang? } (qat'iy). */
  @Post("solve")
  solve(@Req() req: { user: { sub: string } }, @Body() b: unknown) {
    return this.solver.solve(req.user.sub, b);
  }
}
