import { Inject, Injectable } from "@nestjs/common";
import { STORAGE_PROVIDER, type StorageProvider } from "../../storage/storage.provider";
import type { ReceiptStore } from "../application/receipt-store.port";

/** Receipt files through the storage module (payment's adapter of RECEIPT_STORE). */
@Injectable()
export class StorageReceiptStore implements ReceiptStore {
  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  put(key: string, buffer: Buffer, mime?: string): Promise<void> {
    return this.storage.put(key, buffer, mime);
  }

  signedUrl(id: string, userId: string, ttlSec: number): string {
    return this.storage.signedUrl(id, userId, ttlSec);
  }
}
