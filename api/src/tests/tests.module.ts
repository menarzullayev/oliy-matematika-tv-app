import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { TestsService } from "./tests.service";
import { TestsController } from "./tests.controller";
import { PracticeService } from "./practice.service";
import { PracticeController } from "./practice.controller";
import { JwtGuard } from "../auth/jwt.guard";
import { RaschModule } from "../rasch/rasch.module";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() }), RaschModule],
  providers: [TestsService, PracticeService, JwtGuard],
  controllers: [TestsController, PracticeController],
})
export class TestsModule {}
