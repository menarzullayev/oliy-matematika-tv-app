import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { ScheduleModule } from "@nestjs/schedule";
import { JwtGuard } from "../auth/jwt.guard";
import { RolesGuard } from "../auth/roles.guard";
import { LiveService } from "./live.service";
import { DuelService } from "./duel.service";
import { LiveController } from "./live.controller";
import { LiveGateway } from "./live.gateway";
import { LiveAdminService } from "./live-admin.service";
import { LiveAdminController } from "./live-admin.controller";
import { LiveSchedulerService } from "./live-scheduler.service";
import { jwtSecret } from "../common/jwt-secret";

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
    LiveGateway,
    LiveAdminService,
    LiveSchedulerService,
    JwtGuard,
    RolesGuard,
  ],
  controllers: [LiveController, LiveAdminController],
})
export class LiveModule {}
