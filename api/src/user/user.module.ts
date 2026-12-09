import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { RolesGuard } from "../auth/roles.guard";
import { UserService } from "./user.service";
import { EngagementService } from "./engagement.service";
import { ReengageService } from "./reengage.service";
import { PathService } from "./path.service";
import { GroupService } from "./group.service";
import { PrizeService } from "./prize.service";
import { UserController } from "./user.controller";
import { PrizeController } from "./prize.controller";

@Module({
  imports: [
    JwtModule.register({ secret: process.env.JWT_SECRET || "dev-insecure-secret-change-me" }),
  ],
  providers: [
    UserService,
    JwtGuard,
    RolesGuard,
    EngagementService,
    ReengageService,
    PathService,
    GroupService,
    PrizeService,
  ],
  controllers: [UserController, PrizeController],
})
export class UserModule {}
