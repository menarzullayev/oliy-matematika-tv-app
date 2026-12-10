import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AnalyticsService } from "./application/analytics.service";
import { ANALYTICS_REPOSITORY } from "./application/analytics.repository";
import { PrismaAnalyticsRepository } from "./infrastructure/prisma-analytics.repository";
import { AdminAnnouncementsService } from "./application/admin-announcements.service";
import { ADMIN_ANNOUNCEMENTS_REPOSITORY } from "./application/admin-announcements.repository";
import { PrismaAdminAnnouncementsRepository } from "./infrastructure/prisma-admin-announcements.repository";
import { AdminTestsService } from "./application/admin-tests.service";
import { AdminCollectionsService } from "./application/admin-collections.service";
import { AdminSimulatorsService } from "./application/admin-simulators.service";
import { AdminCoursesService } from "./application/admin-courses.service";
import { AdminTaxonomyService } from "./application/admin-taxonomy.service";
import { AdminUsersService } from "./application/admin-users.service";
import { ADMIN_USERS_REPOSITORY } from "./application/admin-users.repository";
import { PrismaAdminUsersRepository } from "./infrastructure/prisma-admin-users.repository";
import { ADMIN_SIMULATORS_REPOSITORY } from "./application/admin-simulators.repository";
import { ADMIN_COURSES_REPOSITORY } from "./application/admin-courses.repository";
import { ADMIN_TAXONOMY_REPOSITORY } from "./application/admin-taxonomy.repository";
import { PrismaAdminSimulatorsRepository } from "./infrastructure/prisma-admin-simulators.repository";
import { PrismaAdminCoursesRepository } from "./infrastructure/prisma-admin-courses.repository";
import { PrismaAdminTaxonomyRepository } from "./infrastructure/prisma-admin-taxonomy.repository";
import { ADMIN_TESTS_REPOSITORY } from "./application/admin-tests.repository";
import { ADMIN_COLLECTIONS_REPOSITORY } from "./application/admin-collections.repository";
import { PrismaAdminTestsRepository } from "./infrastructure/prisma-admin-tests.repository";
import { PrismaAdminCollectionsRepository } from "./infrastructure/prisma-admin-collections.repository";
import { AdminController } from "./presentation/admin.controller";
import { AnalyticsController } from "./presentation/analytics.controller";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    AdminTestsService,
    AdminCollectionsService,
    AdminSimulatorsService,
    AdminCoursesService,
    AdminTaxonomyService,
    AdminUsersService,
    AdminAnnouncementsService,
    AnalyticsService,
    JwtGuard,
    RolesGuard,
    { provide: ADMIN_TESTS_REPOSITORY, useClass: PrismaAdminTestsRepository },
    { provide: ADMIN_COLLECTIONS_REPOSITORY, useClass: PrismaAdminCollectionsRepository },
    { provide: ADMIN_SIMULATORS_REPOSITORY, useClass: PrismaAdminSimulatorsRepository },
    { provide: ADMIN_COURSES_REPOSITORY, useClass: PrismaAdminCoursesRepository },
    { provide: ADMIN_TAXONOMY_REPOSITORY, useClass: PrismaAdminTaxonomyRepository },
    { provide: ADMIN_USERS_REPOSITORY, useClass: PrismaAdminUsersRepository },
    { provide: ADMIN_ANNOUNCEMENTS_REPOSITORY, useClass: PrismaAdminAnnouncementsRepository },
    { provide: ANALYTICS_REPOSITORY, useClass: PrismaAnalyticsRepository },
  ],
  controllers: [AdminController, AnalyticsController],
})
export class AdminModule {}
