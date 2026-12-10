import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AdminService } from "./admin.service";
import { AnalyticsService } from "./analytics.service";
import { AdminTestsService } from "./application/admin-tests.service";
import { AdminCollectionsService } from "./application/admin-collections.service";
import { ADMIN_TESTS_REPOSITORY } from "./application/admin-tests.repository";
import { ADMIN_COLLECTIONS_REPOSITORY } from "./application/admin-collections.repository";
import { PrismaAdminTestsRepository } from "./infrastructure/prisma-admin-tests.repository";
import { PrismaAdminCollectionsRepository } from "./infrastructure/prisma-admin-collections.repository";
import { AdminController } from "./presentation/admin.controller";
import { AnalyticsController } from "./presentation/analytics.controller";
import { JwtGuard } from "../auth/jwt.guard";
import { RolesGuard } from "../auth/roles.guard";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    AdminService,
    AdminTestsService,
    AdminCollectionsService,
    AnalyticsService,
    JwtGuard,
    RolesGuard,
    { provide: ADMIN_TESTS_REPOSITORY, useClass: PrismaAdminTestsRepository },
    { provide: ADMIN_COLLECTIONS_REPOSITORY, useClass: PrismaAdminCollectionsRepository },
  ],
  controllers: [AdminController, AnalyticsController],
})
export class AdminModule {}
