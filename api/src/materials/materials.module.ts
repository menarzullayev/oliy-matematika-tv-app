import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { FileAccessGuard } from "../auth/presentation/file-access.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { STORAGE_PROVIDER } from "../storage/storage.provider";
import { LocalStorageProvider } from "../storage/local-storage.provider";
import { MaterialsService } from "./application/materials.service";
import { MaterialsAdminService } from "./application/materials-admin.service";
import {
  MATERIALS_CHANNEL,
  MATERIALS_FILES,
  MATERIALS_REPOSITORY,
} from "./application/materials.repository";
import { PrismaMaterialsRepository } from "./infrastructure/prisma-materials.repository";
import { StorageMaterialsFiles } from "./infrastructure/storage-materials.files";
import { TelegramChannelGate } from "./infrastructure/telegram-channel.gate";
import { MaterialsController } from "./presentation/materials.controller";
import { MaterialsAdminController } from "./presentation/materials-admin.controller";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    MaterialsService,
    MaterialsAdminService,
    { provide: MATERIALS_REPOSITORY, useClass: PrismaMaterialsRepository },
    { provide: MATERIALS_FILES, useClass: StorageMaterialsFiles },
    { provide: MATERIALS_CHANNEL, useClass: TelegramChannelGate },
    // StorageProvider — hozir Local; keyin R2 shu token ostida almashadi [ADR-0027].
    { provide: STORAGE_PROVIDER, useClass: LocalStorageProvider },
    JwtGuard,
    FileAccessGuard,
    RolesGuard,
  ],
  controllers: [MaterialsController, MaterialsAdminController],
})
export class MaterialsModule {}
