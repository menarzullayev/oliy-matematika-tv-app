import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { ExamReportsService } from "../application/exam-reports.service";

@UseGuards(JwtGuard)
@Controller("exam-reports")
export class ExamReportsController {
  constructor(private readonly svc: ExamReportsService) {}

  @Post()
  submit(@Req() req: { user: { sub: string } }, @Body() b: unknown) {
    return this.svc.submit(req.user.sub, b);
  }

  @Get("mine")
  mine(@Req() req: { user: { sub: string } }) {
    return this.svc.mine(req.user.sub);
  }

  @Get("approved")
  approved(@Query("exam") exam?: string) {
    return this.svc.publicList(exam);
  }
}

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin/exam-reports")
export class ExamReportsAdminController {
  constructor(private readonly svc: ExamReportsService) {}

  @Get()
  list(@Query("status") status?: string) {
    return this.svc.adminList(status);
  }

  @Patch(":id")
  review(@Req() req: { user: { sub: string } }, @Param("id") id: string, @Body() b: unknown) {
    return this.svc.review(req.user.sub, id, b);
  }
}
