import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { RaschService } from "./application/rasch.service";
import { RASCH_REPOSITORY } from "./application/rasch.repository";
import { PrismaRaschRepository } from "./infrastructure/prisma-rasch.repository";
import { RaschController } from "./presentation/rasch.controller";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { jwtSecret } from "../common/jwt-secret";

/** Rasch feature: the service and its route GET /attempts/:id/rasch (the same path as before). */
@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    RaschService,
    { provide: RASCH_REPOSITORY, useClass: PrismaRaschRepository },
    JwtGuard,
  ],
  controllers: [RaschController],
})
export class RaschModule {}
