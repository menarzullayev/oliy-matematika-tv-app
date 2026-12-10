import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { jwtSecret } from "../common/jwt-secret";
import { EngagementService } from "./application/engagement.service";
import { GroupService } from "./application/group.service";
import { PathService } from "./application/path.service";
import { PrizeService } from "./application/prize.service";
import { ReengageService } from "./application/reengage.service";
import { UserService } from "./application/user.service";
import {
  REENGAGE_SENDER,
  USER_ADMIN_NOTIFIER,
  USER_AVATAR_CACHE,
  USER_AVATAR_SOURCE,
  USER_REPOSITORY,
} from "./application/user.repository";
import { PrismaUserRepository } from "./infrastructure/prisma-user.repository";
import {
  RedisAvatarCache,
  TelegramAdminNotifier,
  TelegramAvatarSource,
  TelegramReengageSender,
} from "./infrastructure/user-telegram.adapters";
import { PrizeController } from "./presentation/prize.controller";
import { PrizeSnapshotJob } from "./presentation/prize-snapshot.job";
import { ReengageLoop } from "./presentation/reengage-loop";
import { UserController } from "./presentation/user.controller";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    UserService,
    JwtGuard,
    RolesGuard,
    EngagementService,
    ReengageService,
    PathService,
    GroupService,
    PrizeService,
    ReengageLoop,
    PrizeSnapshotJob,
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    { provide: USER_AVATAR_CACHE, useClass: RedisAvatarCache },
    { provide: USER_AVATAR_SOURCE, useClass: TelegramAvatarSource },
    { provide: REENGAGE_SENDER, useClass: TelegramReengageSender },
    { provide: USER_ADMIN_NOTIFIER, useClass: TelegramAdminNotifier },
  ],
  controllers: [UserController, PrizeController],
})
export class UserModule {}
