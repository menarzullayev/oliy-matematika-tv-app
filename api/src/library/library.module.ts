import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { RolesGuard } from "../auth/roles.guard";
import { LibraryService } from "./library.service";
import { LibraryController, LibraryAdminController } from "./library.controller";

@Module({
  imports: [
    JwtModule.register({ secret: process.env.JWT_SECRET || "dev-insecure-secret-change-me" }),
  ],
  providers: [LibraryService, JwtGuard, RolesGuard],
  controllers: [LibraryController, LibraryAdminController],
})
export class LibraryModule {}
