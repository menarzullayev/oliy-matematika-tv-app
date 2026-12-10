import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { jwtSecret } from "../common/jwt-secret";
import { LibraryService } from "./application/library.service";
import { LIBRARY_REPOSITORY } from "./application/library.repository";
import { PrismaLibraryRepository } from "./infrastructure/prisma-library.repository";
import { LibraryController, LibraryAdminController } from "./presentation/library.controller";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    LibraryService,
    { provide: LIBRARY_REPOSITORY, useClass: PrismaLibraryRepository },
    JwtGuard,
    RolesGuard,
  ],
  controllers: [LibraryController, LibraryAdminController],
})
export class LibraryModule {}
