import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { jwtSecret } from "../common/jwt-secret";
import { SOLVER_PROVIDER } from "./application/solver.provider";
import { SOLVE_QUOTA } from "./application/solve-quota.port";
import { SolverService } from "./application/solver.service";
import { PrismaSolveQuota } from "./infrastructure/prisma-solve-quota";
import { providerFromEnv } from "./infrastructure/solver.providers";
import { SolverController } from "./presentation/solver.controller";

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
