import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthService } from "./auth.service";
import { AuthController } from "./auth.controller";
import { JwtGuard } from "./jwt.guard";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [
    JwtModule.register({
      secret: jwtSecret(),
    }),
  ],
  providers: [AuthService, JwtGuard],
  controllers: [AuthController],
})
export class AuthModule {}
