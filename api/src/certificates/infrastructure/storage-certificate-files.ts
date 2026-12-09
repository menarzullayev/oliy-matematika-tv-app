import { Inject, Injectable } from "@nestjs/common";
import type { Readable } from "stream";
import { STORAGE_PROVIDER, type StorageProvider } from "../../storage/storage.provider";
import type { CertificateFiles } from "../application/certificates.repository";

/** Certificate files on the feature's StorageProvider (the same token the module binds). */
@Injectable()
export class StorageCertificateFiles implements CertificateFiles {
  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  put(key: string, buffer: Buffer, mime: string): Promise<void> {
    return this.storage.put(key, buffer, mime);
  }

  getStream(key: string): Promise<Readable> {
    return this.storage.getStream(key);
  }
}
