import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { CoursesService } from "./application/courses.service";
import { COURSES_REPOSITORY } from "./application/courses.repository";
import { PrismaCoursesRepository } from "./infrastructure/prisma-courses.repository";
import { CoursesController } from "./presentation/courses.controller";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    CoursesService,
    { provide: COURSES_REPOSITORY, useClass: PrismaCoursesRepository },
    JwtGuard,
  ],
  controllers: [CoursesController],
})
export class CoursesModule {}
