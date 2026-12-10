/** Receipt storage as payment uses it (Y1-1b, 0008.123). Adapter over the storage module lives in payment/infrastructure. */
export const RECEIPT_STORE = Symbol("RECEIPT_STORE");

export interface ReceiptStore {
  put(key: string, buffer: Buffer, mime?: string): Promise<void>;
  /** The stored bytes, or null when the file is gone. */
  get(key: string): Promise<Buffer | null>;
  signedUrl(id: string, userId: string, ttlSec: number): string;
}
