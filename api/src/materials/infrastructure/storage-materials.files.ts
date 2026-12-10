import { Inject, Injectable } from "@nestjs/common";
import type { Readable } from "stream";
import { STORAGE_PROVIDER, type StorageProvider } from "../../storage/storage.provider";
import { LocalStorageProvider } from "../../storage/local-storage.provider";
import { verifyToken } from "../../shared/domain/signing";
import type { MaterialsFiles } from "../application/materials.repository";

/** File store of the materials feature: the StorageProvider the module binds, plus the signed download tokens. */
@Injectable()
export class StorageMaterialsFiles implements MaterialsFiles {
  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  newKey(topicId: string, fileId: string, ext: string): string {
    return LocalStorageProvider.buildKey(topicId, fileId, ext);
  }

  put(key: string, buffer: Buffer, mime?: string): Promise<void> {
    return this.storage.put(key, buffer, mime);
  }

  delete(key: string): Promise<void> {
    return this.storage.delete(key);
  }

  getStream(key: string, range?: { start: number; end: number }): Promise<Readable> {
    return this.storage.getStream(key, range);
  }

  size(key: string): Promise<number | null> {
    return this.storage.size(key);
  }

  signedUrl(id: string, userId: string, ttlSec: number): string {
    return this.storage.signedUrl(id, userId, ttlSec);
  }

  verifyToken(fileId: string, userId: string, token: string, secret: string): boolean {
    return verifyToken(fileId, userId, token, secret);
  }
}
