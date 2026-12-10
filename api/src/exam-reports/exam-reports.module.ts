import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { ExamReportsService } from "./application/exam-reports.service";
import { EXAM_REPORTS_REPOSITORY } from "./application/exam-reports.repository";
import { PrismaExamReportsRepository } from "./infrastructure/prisma-exam-reports.repository";
import {
  ExamReportsController,
  ExamReportsAdminController,
} from "./presentation/exam-reports.controller";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    ExamReportsService,
    { provide: EXAM_REPORTS_REPOSITORY, useClass: PrismaExamReportsRepository },
    JwtGuard,
    RolesGuard,
  ],
  controllers: [ExamReportsController, ExamReportsAdminController],
})
export class ExamReportsModule {}
