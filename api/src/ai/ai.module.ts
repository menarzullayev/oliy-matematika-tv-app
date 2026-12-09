import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { RolesGuard } from "../auth/roles.guard";
import { AiConfigController, AiConfigService } from "./ai-config.service";
import { AiQueueService } from "./ai-queue.service";
import { AiSolveService } from "./ai-solve.service";
import { AiDailyService } from "./ai-daily.service"; // [workstream K]

@Module({
  imports: [
    JwtModule.register({ secret: process.env.JWT_SECRET || "dev-insecure-secret-change-me" }),
  ],
  controllers: [AiConfigController],
  providers: [
    AiQueueService,
    AiSolveService,
    AiConfigService,
    JwtGuard,
    RolesGuard,
    AiDailyService,
  ], // AiDailyService: [workstream K]
  exports: [AiQueueService, AiSolveService, AiConfigService, AiDailyService], // AiDailyService: [workstream K]
})
export class AiModule {}
