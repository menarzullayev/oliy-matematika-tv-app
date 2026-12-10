import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { JwtGuard } from "../../auth/jwt.guard";
import { RolesGuard } from "../../auth/roles.guard";
import { Roles } from "../../auth/roles.decorator";
import { AdminService } from "../admin.service";
import { AdminTestsService } from "../application/admin-tests.service";
import { AdminCollectionsService } from "../application/admin-collections.service";

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin")
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly tests: AdminTestsService,
    private readonly collections: AdminCollectionsService,
  ) {}

  @Post("tests")
  create(@Body() dto: Parameters<AdminTestsService["createTest"]>[0]) {
    return this.tests.createTest(dto);
  }

  @Get("tests")
  list() {
    return this.tests.listTests();
  }

  @Get("tests/:id")
  getOne(@Param("id") id: string, @Query("lang") lang = "uz") {
    return this.tests.getTestDetail(id, lang);
  }

  @Patch("tests/:id")
  update(@Param("id") id: string, @Body() dto: Parameters<AdminTestsService["updateTest"]>[1]) {
    return this.tests.updateTest(id, dto);
  }

  @Delete("tests/:id")
  remove(@Param("id") id: string) {
    return this.tests.softDelete(id);
  }

  // ─────────────── Savol / Variant CRUD (mavjud testga) ───────────────
  @Post("tests/:id/questions")
  addQuestion(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminTestsService["addQuestion"]>[1],
  ) {
    return this.tests.addQuestion(id, dto);
  }

  @Patch("questions/:id")
  updateQuestion(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminTestsService["updateQuestion"]>[1],
  ) {
    return this.tests.updateQuestion(id, dto);
  }

  @Delete("questions/:id")
  removeQuestion(@Param("id") id: string) {
    return this.tests.softDeleteQuestion(id);
  }

  @Post("questions/:id/options")
  addOption(@Param("id") id: string, @Body() dto: Parameters<AdminTestsService["addOption"]>[1]) {
    return this.tests.addOption(id, dto);
  }

  @Patch("options/:id")
  updateOption(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminTestsService["updateOption"]>[1],
  ) {
    return this.tests.updateOption(id, dto);
  }

  @Delete("options/:id")
  removeOption(@Param("id") id: string) {
    return this.tests.softDeleteOption(id);
  }

  // ─────────────── Simulyator (M2) ───────────────
  @Post("simulators")
  createSimulator(@Body() dto: Parameters<AdminService["createSimulator"]>[0]) {
    return this.admin.createSimulator(dto);
  }

  @Get("simulators")
  listSimulators() {
    return this.admin.listSimulators();
  }

  @Patch("simulators/:id")
  updateSimulator(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminService["updateSimulator"]>[1],
  ) {
    return this.admin.updateSimulator(id, dto);
  }

  @Delete("simulators/:id")
  removeSimulator(@Param("id") id: string) {
    return this.admin.softDeleteSimulator(id);
  }

  // ─────────────── [Y2] Situatsiya muharriri (mavjud simulyatorga) ───────────────
  @Get("simulators/:id/detail")
  simulatorDetail(@Param("id") id: string, @Query("lang") lang = "uz") {
    return this.admin.getSimulatorDetail(id, lang);
  }

  @Post("simulators/:id/situations")
  createSituation(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminService["createSituation"]>[1],
  ) {
    return this.admin.createSituation(id, dto);
  }

  @Delete("situations/:id")
  removeSituation(@Param("id") id: string) {
    return this.admin.softDeleteSituation(id);
  }

  // ─────────────── Kurs / Dars (M3) ───────────────
  @Post("courses")
  createCourse(@Body() dto: Parameters<AdminService["createCourse"]>[0]) {
    return this.admin.createCourse(dto);
  }

  @Get("courses")
  listCourses() {
    return this.admin.listCourses();
  }

  @Patch("courses/:id")
  updateCourse(@Param("id") id: string, @Body() dto: Parameters<AdminService["updateCourse"]>[1]) {
    return this.admin.updateCourse(id, dto);
  }

  @Delete("courses/:id")
  removeCourse(@Param("id") id: string) {
    return this.admin.softDeleteCourse(id);
  }

  // ─────────────── Dars CRUD (mavjud kursga) ───────────────
  @Post("courses/:id/lessons")
  addLesson(@Param("id") id: string, @Body() dto: Parameters<AdminService["addLesson"]>[1]) {
    return this.admin.addLesson(id, dto);
  }

  @Patch("lessons/:id")
  updateLesson(@Param("id") id: string, @Body() dto: Parameters<AdminService["updateLesson"]>[1]) {
    return this.admin.updateLesson(id, dto);
  }

  @Delete("lessons/:id")
  removeLesson(@Param("id") id: string) {
    return this.admin.softDeleteLesson(id);
  }

  // ─────────────── Test to'plamlari (Collections) ───────────────
  @Post("test-collections")
  createCollection(@Body() dto: Parameters<AdminCollectionsService["createCollection"]>[0]) {
    return this.collections.createCollection(dto);
  }

  @Get("test-collections")
  listCollectionsAdmin() {
    return this.collections.listCollectionsAdmin();
  }

  @Patch("test-collections/:id")
  updateCollection(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminCollectionsService["updateCollection"]>[1],
  ) {
    return this.collections.updateCollection(id, dto);
  }

  @Delete("test-collections/:id")
  removeCollection(@Param("id") id: string) {
    return this.collections.softDeleteCollection(id);
  }

  // ─────────────── Foydalanuvchilar ───────────────
  @Get("users")
  listUsers(
    @Query("search") search?: string,
    @Query("role") role?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    return this.admin.listUsers({
      search,
      role,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  /** Rolni FAQAT superadmin o'zgartira oladi (imtiyoz eskalatsiyasidan himoya). */
  @Patch("users/:id")
  updateUser(
    @Req() req: { user: { role: string } },
    @Param("id") id: string,
    @Body() dto: Parameters<AdminService["updateUser"]>[1],
  ) {
    return this.admin.updateUser(id, dto, req.user.role === "superadmin");
  }

  // ─────────────── [№21] E'lonlar ───────────────
  @Get("announcements")
  listAnnouncements() {
    return this.admin.listAnnouncements();
  }

  @Post("announcements")
  createAnnouncement(@Body() dto: Parameters<AdminService["createAnnouncement"]>[0]) {
    return this.admin.createAnnouncement(dto);
  }

  @Patch("announcements/:id")
  updateAnnouncement(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminService["updateAnnouncement"]>[1],
  ) {
    return this.admin.updateAnnouncement(id, dto);
  }

  @Delete("announcements/:id")
  deleteAnnouncement(@Param("id") id: string) {
    return this.admin.deleteAnnouncement(id);
  }

  // ─────────────── [T17/T30] Modullar va mavzular ───────────────
  @Get("modules")
  listModules() {
    return this.admin.listModules();
  }

  @Get("topics")
  listTopics(@Query("moduleId") moduleId?: string) {
    return this.admin.listTopics(moduleId);
  }

  @Post("topics")
  createTopic(@Body() dto: Parameters<AdminService["createTopic"]>[0]) {
    return this.admin.createTopic(dto);
  }

  @Patch("topics/:id")
  updateTopic(@Param("id") id: string, @Body() dto: Parameters<AdminService["updateTopic"]>[1]) {
    return this.admin.updateTopic(id, dto);
  }

  @Delete("topics/:id")
  deleteTopic(@Param("id") id: string) {
    return this.admin.deleteTopic(id);
  }
}
