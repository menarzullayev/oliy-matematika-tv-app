import { Injectable } from "@nestjs/common";
import { createReadStream, existsSync } from "fs";
import { mkdir, stat, unlink, writeFile } from "fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "path";
import { Readable } from "stream";
import { StorageProvider } from "./storage.provider";
import { makeToken } from "../shared/domain/signing";
import { jwtSecret } from "../common/jwt-secret";

/**
 * Lokal disk StorageProvider — fayllar `api/storage/` ostida saqlanadi.
 * `signedUrl` HMAC token qaytaradi (JWT_SECRET bilan), server tomonda tekshiriladi.
 * `.gitignore`da (yuklangan fayllar commit qilinmaydi).
 */
@Injectable()
export class LocalStorageProvider implements StorageProvider {
  // api/dist/... yoki api/src/... dan -> api/storage
  private readonly root = process.env.STORAGE_ROOT || resolve(__dirname, "../../storage");
  private readonly secret = jwtSecret();

  private full(key: string): string {
    // Bo'sh key root katalogining o'zini beradi (EISDIR/traversal xavfi) — rad etamiz.
    if (typeof key !== "string" || key.trim() === "") {
      throw new Error("Storage key bo'sh");
    }
    // Path traversal himoyasi: normalizatsiya qilingan yo'l root ichida qolishi shart.
    const target = resolve(this.root, key);
    // path.relative platformadan mustaqil (Windows'da "\\" separator: root + "/" tekshiruvi har doim rad etardi)
    const rel = relative(this.root, target);
    if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
      throw new Error("Storage key noto'g'ri (traversal)");
    }
    return target;
  }

  async put(key: string, buffer: Buffer, _mime?: string): Promise<void> {
    const target = this.full(key);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, buffer);
  }

  async getStream(key: string, range?: { start: number; end: number }): Promise<Readable> {
    const target = this.full(key);
    if (!existsSync(target)) throw new Error("Fayl topilmadi");
    // [B4/O5] Range berilsa faqat shu bayt oralig'ini o'qiymiz (media seek / 206).
    return range
      ? createReadStream(target, { start: range.start, end: range.end })
      : createReadStream(target);
  }

  async size(key: string): Promise<number | null> {
    const target = this.full(key);
    try {
      const s = await stat(target);
      return s.size;
    } catch {
      return null;
    }
  }

  signedUrl(id: string, userId: string, ttlSec: number): string {
    const token = makeToken(id, userId, this.secret, ttlSec);
    return `/api/v1/files/${id}/download?token=${encodeURIComponent(token)}&u=${encodeURIComponent(userId)}`;
  }

  async delete(key: string): Promise<void> {
    const target = this.full(key);
    try {
      await unlink(target);
    } catch {
      // Fayl yo'q bo'lsa jim o'tamiz.
    }
  }

  /** Topic + fayl id asosida barqaror storage kalitini yasaydi. */
  static buildKey(topicId: string, fileId: string, ext: string): string {
    const safeExt = ext.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);
    return join(topicId, `${fileId}${safeExt ? "." + safeExt : ""}`);
  }
}
