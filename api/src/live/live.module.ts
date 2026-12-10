import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { ScheduleModule } from "@nestjs/schedule";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { jwtSecret } from "../common/jwt-secret";
import { LiveService } from "./application/live.service";
import { DuelService } from "./application/duel.service";
import { LiveAdminService } from "./application/live-admin.service";
import { LiveSchedulerService } from "./application/live-scheduler.service";
import { LIVE_REPOSITORY, LIVE_TOKENS } from "./application/live.repository";
import { PrismaLiveRepository } from "./infrastructure/prisma-live.repository";
import { JwtLiveTokens } from "./infrastructure/jwt-live.tokens";
import { LiveController } from "./presentation/live.controller";
import { LiveAdminController } from "./presentation/live-admin.controller";
import { LiveGateway } from "./presentation/live.gateway";
import { LiveSchedulerJob } from "./presentation/live-scheduler.job";

@Module({
  imports: [
    JwtModule.register({ secret: jwtSecret() }),
    // Jadvalli live sessiya cron [MP-056]. Bitta instans uchun yetarli;
    // ko'p-instans deploy'da leader-lock kerak bo'ladi.
    ScheduleModule.forRoot(),
  ],
  providers: [
    LiveService,
    DuelService,
    LiveAdminService,
    LiveSchedulerService,
    { provide: LIVE_REPOSITORY, useClass: PrismaLiveRepository },
    { provide: LIVE_TOKENS, useClass: JwtLiveTokens },
    LiveSchedulerJob,
    LiveGateway,
    JwtGuard,
    RolesGuard,
  ],
  controllers: [LiveController, LiveAdminController],
})
export class LiveModule {}
