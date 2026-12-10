import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { SimulatorService } from "./application/simulator.service";
import { SIMULATOR_REPOSITORY } from "./application/simulator.repository";
import { PrismaSimulatorRepository } from "./infrastructure/prisma-simulator.repository";
import { SimulatorController } from "./presentation/simulator.controller";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    SimulatorService,
    { provide: SIMULATOR_REPOSITORY, useClass: PrismaSimulatorRepository },
    JwtGuard,
  ],
  controllers: [SimulatorController],
})
export class SimulatorModule {}
