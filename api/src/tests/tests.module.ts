import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { TestsService } from "./tests.service";
import { TestsController } from "./tests.controller";
import { PracticeService } from "./practice.service";
import { PracticeController } from "./practice.controller";
import { JwtGuard } from "../auth/jwt.guard";
import { RaschService } from "../rasch/rasch.service";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [TestsService, PracticeService, RaschService, JwtGuard],
  controllers: [TestsController, PracticeController],
})
export class TestsModule {}
