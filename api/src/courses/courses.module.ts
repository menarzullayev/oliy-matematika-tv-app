import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { CoursesService } from "./courses.service";
import { CoursesController } from "./courses.controller";
import { JwtGuard } from "../auth/jwt.guard";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [CoursesService, JwtGuard],
  controllers: [CoursesController],
})
export class CoursesModule {}
