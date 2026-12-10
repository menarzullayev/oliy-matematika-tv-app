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
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { AdminTestsService } from "../application/admin-tests.service";
import { AdminCollectionsService } from "../application/admin-collections.service";
import { AdminAnnouncementsService } from "../application/admin-announcements.service";
import { AdminSimulatorsService } from "../application/admin-simulators.service";
import { AdminCoursesService } from "../application/admin-courses.service";
import { AdminTaxonomyService } from "../application/admin-taxonomy.service";
import { AdminUsersService } from "../application/admin-users.service";

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin")
export class AdminController {
  constructor(
    private readonly tests: AdminTestsService,
    private readonly collections: AdminCollectionsService,
    private readonly simulators: AdminSimulatorsService,
    private readonly courses: AdminCoursesService,
    private readonly taxonomy: AdminTaxonomyService,
    private readonly users: AdminUsersService,
    private readonly announcements: AdminAnnouncementsService,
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
  createSimulator(@Body() dto: Parameters<AdminSimulatorsService["createSimulator"]>[0]) {
    return this.simulators.createSimulator(dto);
  }

  @Get("simulators")
  listSimulators() {
    return this.simulators.listSimulators();
  }

  @Patch("simulators/:id")
  updateSimulator(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminSimulatorsService["updateSimulator"]>[1],
  ) {
    return this.simulators.updateSimulator(id, dto);
  }

  @Delete("simulators/:id")
  removeSimulator(@Param("id") id: string) {
    return this.simulators.softDeleteSimulator(id);
  }

  // ─────────────── [Y2] Situatsiya muharriri (mavjud simulyatorga) ───────────────
  @Get("simulators/:id/detail")
  simulatorDetail(@Param("id") id: string, @Query("lang") lang = "uz") {
    return this.simulators.getSimulatorDetail(id, lang);
  }

  @Post("simulators/:id/situations")
  createSituation(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminSimulatorsService["createSituation"]>[1],
  ) {
    return this.simulators.createSituation(id, dto);
  }

  @Delete("situations/:id")
  removeSituation(@Param("id") id: string) {
    return this.simulators.softDeleteSituation(id);
  }

  // ─────────────── Kurs / Dars (M3) ───────────────
  @Post("courses")
  createCourse(@Body() dto: Parameters<AdminCoursesService["createCourse"]>[0]) {
    return this.courses.createCourse(dto);
  }

  @Get("courses")
  listCourses() {
    return this.courses.listCourses();
  }

  @Patch("courses/:id")
  updateCourse(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminCoursesService["updateCourse"]>[1],
  ) {
    return this.courses.updateCourse(id, dto);
  }

  @Delete("courses/:id")
  removeCourse(@Param("id") id: string) {
    return this.courses.softDeleteCourse(id);
  }

  // ─────────────── Dars CRUD (mavjud kursga) ───────────────
  @Post("courses/:id/lessons")
  addLesson(@Param("id") id: string, @Body() dto: Parameters<AdminCoursesService["addLesson"]>[1]) {
    return this.courses.addLesson(id, dto);
  }

  @Patch("lessons/:id")
  updateLesson(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminCoursesService["updateLesson"]>[1],
  ) {
    return this.courses.updateLesson(id, dto);
  }

  @Delete("lessons/:id")
  removeLesson(@Param("id") id: string) {
    return this.courses.softDeleteLesson(id);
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
    return this.users.listUsers({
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
    @Body() dto: Parameters<AdminUsersService["updateUser"]>[1],
  ) {
    return this.users.updateUser(id, dto, req.user.role === "superadmin");
  }

  // ─────────────── [№21] E'lonlar ───────────────
  @Get("announcements")
  listAnnouncements() {
    return this.announcements.listAnnouncements();
  }

  @Post("announcements")
  createAnnouncement(@Body() dto: Parameters<AdminAnnouncementsService["createAnnouncement"]>[0]) {
    return this.announcements.createAnnouncement(dto);
  }

  @Patch("announcements/:id")
  updateAnnouncement(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminAnnouncementsService["updateAnnouncement"]>[1],
  ) {
    return this.announcements.updateAnnouncement(id, dto);
  }

  @Delete("announcements/:id")
  deleteAnnouncement(@Param("id") id: string) {
    return this.announcements.deleteAnnouncement(id);
  }

  // ─────────────── [T17/T30] Modullar va mavzular ───────────────
  @Get("modules")
  listModules() {
    return this.taxonomy.listModules();
  }

  @Get("topics")
  listTopics(@Query("moduleId") moduleId?: string) {
    return this.taxonomy.listTopics(moduleId);
  }

  @Post("topics")
  createTopic(@Body() dto: Parameters<AdminTaxonomyService["createTopic"]>[0]) {
    return this.taxonomy.createTopic(dto);
  }

  @Patch("topics/:id")
  updateTopic(
    @Param("id") id: string,
    @Body() dto: Parameters<AdminTaxonomyService["updateTopic"]>[1],
  ) {
    return this.taxonomy.updateTopic(id, dto);
  }

  @Delete("topics/:id")
  deleteTopic(@Param("id") id: string) {
    return this.taxonomy.deleteTopic(id);
  }
}
