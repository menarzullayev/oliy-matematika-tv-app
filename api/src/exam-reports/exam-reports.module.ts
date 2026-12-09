import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { RolesGuard } from "../auth/roles.guard";
import { ExamReportsService } from "./exam-reports.service";
import { ExamReportsController, ExamReportsAdminController } from "./exam-reports.controller";

@Module({
  imports: [
    JwtModule.register({ secret: process.env.JWT_SECRET || "dev-insecure-secret-change-me" }),
  ],
  providers: [ExamReportsService, JwtGuard, RolesGuard],
  controllers: [ExamReportsController, ExamReportsAdminController],
})
export class ExamReportsModule {}
