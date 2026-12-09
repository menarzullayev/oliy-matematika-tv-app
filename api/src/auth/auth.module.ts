import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthService } from "./application/auth.service";
import { AUTH_REPOSITORY } from "./application/auth.repository";
import { PrismaAuthRepository } from "./infrastructure/prisma-auth.repository";
import { AuthController } from "./presentation/auth.controller";
import { JwtGuard } from "./jwt.guard";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [
    JwtModule.register({
      secret: jwtSecret(),
    }),
  ],
  providers: [AuthService, JwtGuard, { provide: AUTH_REPOSITORY, useClass: PrismaAuthRepository }],
  controllers: [AuthController],
})
export class AuthModule {}
