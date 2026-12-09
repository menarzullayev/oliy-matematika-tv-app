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
import { jwtSecret } from "../common/jwt-secret";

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
  ],
  controllers: [UserController, PrizeController],
})
export class UserModule {}
