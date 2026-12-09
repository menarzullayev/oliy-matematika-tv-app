import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { RolesGuard } from "../auth/roles.guard";
import { ExamReportsService } from "./exam-reports.service";
import { ExamReportsController, ExamReportsAdminController } from "./exam-reports.controller";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [ExamReportsService, JwtGuard, RolesGuard],
  controllers: [ExamReportsController, ExamReportsAdminController],
})
export class ExamReportsModule {}
