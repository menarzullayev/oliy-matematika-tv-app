import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { STORAGE_PROVIDER } from "../storage/storage.provider";
import { LocalStorageProvider } from "../storage/local-storage.provider";
import { CertificatesService } from "./application/certificates.service";
import {
  CERTIFICATE_FILES,
  CERTIFICATE_PDF,
  CERTIFICATES_REPOSITORY,
} from "./application/certificates.repository";
import { PrismaCertificatesRepository } from "./infrastructure/prisma-certificates.repository";
import { PdfCertificateRenderer } from "./infrastructure/pdf-certificate.renderer";
import { StorageCertificateFiles } from "./infrastructure/storage-certificate-files";
import { CertificatesController } from "./presentation/certificates.controller";
import { jwtSecret } from "../common/jwt-secret";

@Module({
  imports: [JwtModule.register({ secret: jwtSecret() })],
  providers: [
    CertificatesService,
    { provide: CERTIFICATES_REPOSITORY, useClass: PrismaCertificatesRepository },
    { provide: CERTIFICATE_PDF, useClass: PdfCertificateRenderer },
    { provide: CERTIFICATE_FILES, useClass: StorageCertificateFiles },
    // StorageProvider — sertifikat PDF (M5 bilan bir xil token) [ADR-0027].
    { provide: STORAGE_PROVIDER, useClass: LocalStorageProvider },
    JwtGuard,
  ],
  controllers: [CertificatesController],
})
export class CertificatesModule {}
