import { Injectable, Logger } from "@nestjs/common";
import { RedisService } from "../../redis/redis.service";
import { notifyAdmin } from "../../common/notify";
import type {
  ReengageMessage,
  ReengageSender,
  UserAdminNotifier,
  UserAvatar,
  UserAvatarCache,
  UserAvatarSource,
} from "../application/user.repository";

const AVATAR_MAX_BYTES = 1_000_000; // eng kichik PhotoSize ~5-30KB; himoya chegarasi

/** Avatar cache in Redis (the port only knows get/set). */
@Injectable()
export class RedisAvatarCache implements UserAvatarCache {
  constructor(private readonly redis: RedisService) {}

  get(key: string): Promise<string | null> {
    return this.redis.get(key);
  }

  set(key: string, value: string, ttlSeconds: number): Promise<void> {
    return this.redis.set(key, value, ttlSeconds);
  }
}

/** Profile photo from the Bot API: getUserProfilePhotos → getFile → download. Any failure is null. */
@Injectable()
export class TelegramAvatarSource implements UserAvatarSource {
  async fetch(telegramId: string): Promise<UserAvatar | null> {
    const token = process.env.BOT_TOKEN;
    if (!token) return null;
    const api = `https://api.telegram.org/bot${token}`;
    try {
      const photosRes = await fetch(`${api}/getUserProfilePhotos?user_id=${telegramId}&limit=1`, {
        signal: AbortSignal.timeout(8000),
      });
      const photos = (await photosRes.json()) as {
        ok: boolean;
        result?: { photos?: { file_id: string }[][] };
      };
      // PhotoSize massivi kichikdan kattaga tartiblangan; [0] (~160px) 24-58px doiralar uchun yetarli.
      const fileId = photos.ok ? photos.result?.photos?.[0]?.[0]?.file_id : undefined;
      if (!fileId) return null;
      const fileRes = await fetch(`${api}/getFile?file_id=${encodeURIComponent(fileId)}`, {
        signal: AbortSignal.timeout(8000),
      });
      const file = (await fileRes.json()) as { ok: boolean; result?: { file_path?: string } };
      const path = file.ok ? file.result?.file_path : undefined;
      if (!path) return null;
      // DIQQAT: bu URL tarkibida BOT_TOKEN bor — faqat server ichida, clientga chiqmaydi.
      const imgRes = await fetch(`https://api.telegram.org/file/bot${token}/${path}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!imgRes.ok) return null;
      const data = Buffer.from(await imgRes.arrayBuffer());
      if (data.length === 0 || data.length > AVATAR_MAX_BYTES) return null;
      // Telegram fayl-serveri odatda application/octet-stream qaytaradi; profil
      // suratlari doim JPEG — aniq rasm-mime bo'lmasa normallashtiramiz.
      const rawMime = imgRes.headers.get("content-type") ?? "";
      const mime = rawMime.startsWith("image/") ? rawMime : "image/jpeg";
      return { mime, data };
    } catch {
      return null; // tarmoq/timeout — surat yo'q kabi (keyingi TTL'da qayta uriniladi)
    }
  }
}

/** Re-engagement message through the Bot API sendMessage, with an "open" button. */
@Injectable()
export class TelegramReengageSender implements ReengageSender {
  private readonly logger = new Logger(TelegramReengageSender.name);

  async send(message: ReengageMessage): Promise<{ ok: boolean; errorCode?: number }> {
    const token = process.env.BOT_TOKEN;
    if (!token) return { ok: false };
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: Number(message.telegramId),
          text: message.text,
          reply_markup: {
            inline_keyboard: [[{ text: "▶️ Ochish", url: deepLink(message.reason) }]],
          },
        }),
      });
      const json = (await res.json()) as { ok: boolean; error_code?: number };
      return { ok: json.ok, errorCode: json.error_code };
    } catch (e) {
      this.logger.warn(`reengage yuborilmadi: ${(e as Error).message}`);
      return { ok: false };
    }
  }
}

function deepLink(reason: string): string {
  const bot = process.env.BOT_USERNAME || "OliyMatematikaTVbot";
  const target = reason === "live_soon" ? "live" : reason === "review_due" ? "review" : "tests";
  return process.env.MINIAPP_MAIN === "1"
    ? `https://t.me/${bot}?startapp=${target}`
    : `https://t.me/${bot}?start=${target}`;
}

/** Admin alert through the existing notifyAdmin (ROOT_TELEGRAM_IDS). */
@Injectable()
export class TelegramAdminNotifier implements UserAdminNotifier {
  notify(text: string): Promise<void> {
    return notifyAdmin(text);
  }
}
