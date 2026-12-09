import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { SOLVER_PROVIDER } from "./solver";
import { providerFromEnv } from "./solver.providers";
import { SolverService } from "./solver.service";
import { SolverController } from "./solver.controller";

@Module({
  imports: [
    JwtModule.register({ secret: process.env.JWT_SECRET || "dev-insecure-secret-change-me" }),
  ],
  // Haqiqiy LLM provayder shu token ostida almashtiriladi (tashqi kalit kerak — hozir ulanmagan).
  providers: [SolverService, JwtGuard, { provide: SOLVER_PROVIDER, useFactory: providerFromEnv }],
  controllers: [SolverController],
})
export class SolverModule {}
