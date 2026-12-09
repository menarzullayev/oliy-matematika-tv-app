import { Injectable, Logger } from "@nestjs/common";
import { RedisService } from "../redis/redis.service";

/**
 * [gibrid] Kanal-a'zolik gating — video darslik uchun "kanal a'zosi YOKI premium".
 * `getChatMember` orqali foydalanuvchi MATERIALS_CHANNEL_ID kanaliga a'zoligini
 * tekshiradi (bot kanal ADMINI bo'lishi shart). Qisqa Redis kesh (rate-limit oldi).
 *
 * Konfiguratsiya:
 *  - MATERIALS_CHANNEL_ID — @username yoki -100... id. O'rnatilmasa gating INERT
 *    (isChannelMember doim false → gate="channel" fayllar faqat premium bilan ochiladi).
 *  - BOT_TOKEN — getChatMember chaqirig'i uchun.
 */
@Injectable()
export class TelegramGateService {
  private readonly logger = new Logger(TelegramGateService.name);
  private static readonly CACHE_TTL = 300; // 5 daqiqa

  constructor(private readonly redis: RedisService) {}

  /** Kanal gating umuman sozlanganmi (admin UI shu bo'yicha "channel" tanlashi mantiqli). */
  isConfigured(): boolean {
    return !!process.env.MATERIALS_CHANNEL_ID && !!process.env.BOT_TOKEN;
  }

  /** Foydalanuvchi materiallar kanaliga a'zomi? (creator/administrator/member). fail-closed. */
  async isChannelMember(telegramId: string | null | undefined): Promise<boolean> {
    const channel = process.env.MATERIALS_CHANNEL_ID;
    const token = process.env.BOT_TOKEN;
    if (!channel || !token || !telegramId) return false;

    const cacheKey = `chanmember:${channel}:${telegramId}`;
    try {
      const cached = await this.redis.get(cacheKey);
      if (cached === "1") return true;
      if (cached === "0") return false;
    } catch {
      /* redis yo'q — jonli tekshiruvga o'tamiz */
    }

    let member = false;
    try {
      const url =
        `https://api.telegram.org/bot${token}/getChatMember` +
        `?chat_id=${encodeURIComponent(channel)}&user_id=${encodeURIComponent(telegramId)}`;
      const res = await fetch(url);
      const json = (await res.json()) as {
        ok: boolean;
        result?: { status?: string; is_member?: boolean };
      };
      const st = json?.result?.status;
      member =
        st === "creator" ||
        st === "administrator" ||
        st === "member" ||
        (st === "restricted" && json?.result?.is_member === true);
    } catch (e) {
      this.logger.warn(`getChatMember xato: ${(e as Error).message}`);
      member = false; // fail-closed
    }

    try {
      await this.redis.set(cacheKey, member ? "1" : "0", TelegramGateService.CACHE_TTL);
    } catch {
      /* kesh best-effort */
    }
    return member;
  }
}
