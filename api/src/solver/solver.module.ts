import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { SOLVER_PROVIDER } from "./solver";
import { providerFromEnv } from "./solver.providers";
import { SolverService } from "./solver.service";
import { SolverController } from "./solver.controller";
import { SOLVE_QUOTA } from "./application/solve-quota.port";
import { PrismaSolveQuota } from "./infrastructure/prisma-solve-quota";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  // Haqiqiy LLM provayder shu token ostida almashtiriladi (tashqi kalit kerak — hozir ulanmagan).
  providers: [
    SolverService,
    JwtGuard,
    { provide: SOLVE_QUOTA, useClass: PrismaSolveQuota },
    { provide: SOLVER_PROVIDER, useFactory: providerFromEnv },
  ],
  controllers: [SolverController],
})
export class SolverModule {}
