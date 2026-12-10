import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { MaterialsAdminService } from "../application/materials-admin.service";

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin")
export class MaterialsAdminController {
  constructor(private readonly admin: MaterialsAdminService) {}

  // ─────────────── Material modul (M5) ───────────────
  @Post("material-modules")
  create(@Body() dto: Parameters<MaterialsAdminService["createModule"]>[0]) {
    return this.admin.createModule(dto);
  }

  @Get("material-modules")
  list() {
    return this.admin.listModules();
  }

  @Patch("material-modules/:id")
  update(
    @Param("id") id: string,
    @Body() dto: Parameters<MaterialsAdminService["updateModule"]>[1],
  ) {
    return this.admin.updateModule(id, dto);
  }

  @Delete("material-modules/:id")
  remove(@Param("id") id: string) {
    return this.admin.softDeleteModule(id);
  }

  // ─────────────── Mavzu (nested) ───────────────
  @Post("material-modules/:id/topics")
  createTopic(
    @Param("id") id: string,
    @Body() dto: Parameters<MaterialsAdminService["createTopic"]>[1],
  ) {
    return this.admin.createTopic(id, dto);
  }

  @Delete("material-topics/:id")
  removeTopic(@Param("id") id: string) {
    return this.admin.softDeleteTopic(id);
  }

  // ─────────────── Fayl yuklash ───────────────
  @Post("materials/:topicId/upload")
  upload(
    @Param("topicId") topicId: string,
    @Body() dto: Parameters<MaterialsAdminService["upload"]>[1],
  ) {
    return this.admin.upload(topicId, dto);
  }

  // [gibrid] Telegram file_id ro'yxatga olish (katta video/media)
  @Post("materials/:topicId/register-telegram")
  registerTelegram(
    @Param("topicId") topicId: string,
    @Body() dto: Parameters<MaterialsAdminService["registerTelegram"]>[1],
  ) {
    return this.admin.registerTelegram(topicId, dto);
  }

  @Delete("material-files/:id")
  removeFile(@Param("id") id: string) {
    return this.admin.softDeleteFile(id);
  }
}
