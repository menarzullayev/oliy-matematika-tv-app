import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthService } from "./application/auth.service";
import { AUTH_REPOSITORY } from "./application/auth.repository";
import { AUTH_TOKENS } from "./application/auth.tokens.port";
import { JwtAuthTokens } from "./infrastructure/jwt-auth-tokens";
import { PrismaAuthRepository } from "./infrastructure/prisma-auth.repository";
import { AuthController } from "./presentation/auth.controller";
import { JwtGuard } from "./presentation/jwt.guard";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [
    JwtModule.register({
      secret: jwtSecret(),
    }),
  ],
  providers: [
    AuthService,
    JwtGuard,
    { provide: AUTH_REPOSITORY, useClass: PrismaAuthRepository },
    { provide: AUTH_TOKENS, useClass: JwtAuthTokens },
  ],
  controllers: [AuthController],
})
export class AuthModule {}
