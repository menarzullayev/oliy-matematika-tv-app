import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/jwt.guard";
import { STORAGE_PROVIDER } from "../storage/storage.provider";
import { LocalStorageProvider } from "../storage/local-storage.provider";
import { CertificatesService } from "./certificates.service";
import { CertificatesController } from "./certificates.controller";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    CertificatesService,
    // StorageProvider — sertifikat PDF (M5 bilan bir xil token) [ADR-0027].
    { provide: STORAGE_PROVIDER, useClass: LocalStorageProvider },
    JwtGuard,
  ],
  controllers: [CertificatesController],
})
export class CertificatesModule {}
