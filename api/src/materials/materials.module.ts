import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { FileAccessGuard } from "../auth/file-access.guard";
import { RolesGuard } from "../auth/roles.guard";
import { STORAGE_PROVIDER } from "../storage/storage.provider";
import { LocalStorageProvider } from "../storage/local-storage.provider";
import { MaterialsService } from "./materials.service";
import { MaterialsAdminService } from "./materials-admin.service";
import { TelegramGateService } from "./telegram-gate.service";
import { MaterialsController } from "./materials.controller";
import { MaterialsAdminController } from "./materials-admin.controller";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    MaterialsService,
    MaterialsAdminService,
    TelegramGateService,
    // StorageProvider — hozir Local; keyin R2 shu token ostida almashadi [ADR-0027].
    { provide: STORAGE_PROVIDER, useClass: LocalStorageProvider },
    JwtGuard,
    FileAccessGuard,
    RolesGuard,
  ],
  controllers: [MaterialsController, MaterialsAdminController],
})
export class MaterialsModule {}
