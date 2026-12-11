import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { AiConfigController, AiConfigService } from "./ai-config.service";
import { AiQueueService } from "./ai-queue.service";
import { AiSolveService } from "./ai-solve.service";
import { AiDailyService } from "./ai-daily.service"; // [workstream K]
import { jwtSecret } from "../common/jwt-secret";

// The webhook module's only door into ai: ai's root files are not layered yet (0008.123), so the
// webhook reaches them through this file. shortcut: drop these re-exports when ai is layered.
export { AiGuest } from "./ai-guest";
export { makeOnboarding } from "./ai-onboarding";
export { bindReferral, parseRefPayload } from "./ai-referral";
export { AiSolveService, fetchRetry } from "./ai-solve.service";
export { AiQueueService } from "./ai-queue.service";
export type { AiProService } from "./ai-pro";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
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
