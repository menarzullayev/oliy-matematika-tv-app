import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { SimulatorService } from "./simulator.service";
import { SimulatorController } from "./simulator.controller";
import { JwtGuard } from "../auth/jwt.guard";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [SimulatorService, JwtGuard],
  controllers: [SimulatorController],
})
export class SimulatorModule {}
