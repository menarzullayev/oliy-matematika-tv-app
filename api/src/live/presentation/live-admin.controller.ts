import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { LiveAdminService } from "../application/live-admin.service";

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin")
export class LiveAdminController {
  constructor(private readonly admin: LiveAdminService) {}

  @Post("live-tests")
  create(@Body() dto: Parameters<LiveAdminService["createLiveTest"]>[0]) {
    return this.admin.createLiveTest(dto);
  }

  @Get("live-tests")
  list() {
    return this.admin.listLiveTests();
  }

  @Patch("live-tests/:id")
  update(@Param("id") id: string, @Body() dto: Parameters<LiveAdminService["updateLiveTest"]>[1]) {
    return this.admin.updateLiveTest(id, dto);
  }

  @Delete("live-tests/:id")
  remove(@Param("id") id: string) {
    return this.admin.softDeleteLiveTest(id);
  }
}
