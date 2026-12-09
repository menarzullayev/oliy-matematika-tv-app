import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { Writable } from "stream";
import { PrismaService } from "../prisma/prisma.service";
import { STORAGE_PROVIDER, StorageProvider } from "../storage/storage.provider";
import { verifyToken } from "../storage/signing";
import { canAccessMaterial } from "./access";
import { TelegramGateService } from "./telegram-gate.service";
import { jwtSecret } from "../common/jwt-secret";

/** Express Response'ning bizga kerak bo'lgan minimal qismi (express type'siz). */
export interface HttpResponseLike extends Writable {
  statusCode: number;
  setHeader(name: string, value: string): void;
  json(body: unknown): void;
}

function tr<T extends { lang: string }>(arr: T[], lang: string): T | undefined {
  return arr.find((x) => x.lang === lang) ?? arr.find((x) => x.lang === "uz") ?? arr[0];
}

/** Signed URL amal muddati (soniya). */
const SIGNED_URL_TTL = Number(process.env.FILE_URL_TTL ?? 300);

@Injectable()
export class MaterialsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly telegramGate: TelegramGateService,
  ) {}

  /** Foydalanuvchi (isPremium/role/telegramId) — kirish nazorati uchun. */
  private async loadUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ForbiddenException();
    return { isPremium: user.isPremium, role: user.role, telegramId: user.telegramId };
  }

  /** [B3/O1] Admin nashrdan olingan (isActive:false) kontentni ham ko'radi (tahrir uchun). */
  private canSeeInactive(user: { role: string }): boolean {
    return user.role === "admin" || user.role === "superadmin";
  }

  /** Material modullar ro'yxati — i18n, tier/demo, topics/files soni. */
  async list(userId: string, lang: string) {
    const user = await this.loadUser(userId);
    const modules = await this.prisma.materialModule.findMany({
      where: { isDeleted: false, isActive: true },
      include: {
        translations: true,
        topics: {
          where: { isDeleted: false, isActive: true },
          select: { _count: { select: { files: { where: { isDeleted: false } } } } },
        },
      },
      orderBy: { order: "asc" },
    });
    return modules.map((m) => ({
      id: m.id,
      name: tr(m.translations, lang)?.name ?? "",
      description: tr(m.translations, lang)?.description ?? "",
      category: m.category,
      tier: m.tier,
      isPremium: m.isPremium,
      isDemo: m.isDemo,
      topicsCount: m.topics.length,
      filesCount: m.topics.reduce((sum, t) => sum + t._count.files, 0),
      hasAccess: canAccessMaterial(m, user),
    }));
  }

  /** Material modul detali — mavzular ro'yxati (fayllar soni bilan). */
  async getModule(userId: string, id: string, lang: string) {
    const user = await this.loadUser(userId);
    const seeInactive = this.canSeeInactive(user);
    const module = await this.prisma.materialModule.findFirst({
      // [B3/O1] Oddiy user faqat nashr etilgan (isActive) modulni ko'radi; admin — hammani.
      where: { id, isDeleted: false, ...(seeInactive ? {} : { isActive: true }) },
      include: {
        translations: true,
        topics: {
          where: { isDeleted: false, isActive: true },
          orderBy: { order: "asc" },
          include: {
            translations: true,
            _count: { select: { files: { where: { isDeleted: false } } } },
          },
        },
      },
    });
    if (!module) throw new NotFoundException("Material moduli topilmadi");
    return {
      id: module.id,
      name: tr(module.translations, lang)?.name ?? "",
      description: tr(module.translations, lang)?.description ?? "",
      category: module.category,
      tier: module.tier,
      isPremium: module.isPremium,
      isDemo: module.isDemo,
      hasAccess: canAccessMaterial(module, user),
      topicsCount: module.topics.length,
      topics: module.topics.map((t) => ({
        id: t.id,
        name: tr(t.translations, lang)?.name ?? "",
        order: t.order,
        filesCount: t._count.files,
      })),
    };
  }

  /** Mavzu detali — fayllar ro'yxati (signed URL bilan, agar kirish bo'lsa). */
  async getTopic(userId: string, id: string, lang: string) {
    const user = await this.loadUser(userId);
    const seeInactive = this.canSeeInactive(user);
    const topic = await this.prisma.materialTopic.findFirst({
      // [B3/O1] Oddiy user uchun mavzu VA ota-modul nashr etilgan bo'lishi shart.
      where: {
        id,
        isDeleted: false,
        ...(seeInactive ? {} : { isActive: true, module: { isDeleted: false, isActive: true } }),
      },
      include: {
        translations: true,
        module: true,
        files: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
    if (!topic) throw new NotFoundException("Mavzu topilmadi");
    const hasAccess = canAccessMaterial(topic.module, user);
    const isAdmin = user.role === "admin" || user.role === "superadmin";
    // [gibrid] Kanal a'zoligini faqat KERAK bo'lsa bir marta hisoblaymiz (channel-gated fayl
    // bor + user premium/admin emas). Har fayl uchun getChatMember chaqirmaymiz.
    const anyChannel = topic.files.some((f) => f.gate === "channel");
    const isMember =
      anyChannel && !user.isPremium && !isAdmin
        ? await this.telegramGate.isChannelMember(user.telegramId)
        : false;
    return {
      id: topic.id,
      moduleId: topic.moduleId,
      name: tr(topic.translations, lang)?.name ?? "",
      order: topic.order,
      hasAccess,
      files: topic.files.map((f) => {
        const isTelegram = f.deliverVia === "telegram";
        // [A2] Fizik yozilmagan (http: storageKey bo'sh; telegram: file_id bo'sh) → halol "hali yo'q".
        const available = isTelegram ? !!f.telegramFileId : !!f.storageKey;
        // Per-fayl kirish: gate="channel" → admin/premium/kanal-a'zosi; aks holda modul tier.
        const fileAccess = f.gate === "channel" ? isAdmin || user.isPremium || isMember : hasAccess;
        return {
          id: f.id,
          name: tr(f.translations, lang)?.name ?? "",
          type: f.type,
          sizeBytes: f.sizeBytes,
          order: f.order,
          available,
          deliverVia: f.deliverVia, // http | telegram
          gate: f.gate, // tier | channel
          hasAccess: fileAccess,
          // http fayl uchun signed URL (telegram fayl deliver endpoint orqali beriladi).
          downloadUrl:
            fileAccess && available && !isTelegram
              ? this.storage.signedUrl(f.id, userId, SIGNED_URL_TTL)
              : null,
        };
      }),
    };
  }

  /**
   * [gibrid] Telegram-yetkazish (deliverVia=telegram) video/media'ni foydalanuvchi
   * chatiga yuboradi. Kirish loadFileForUser'da tekshiriladi (kanal a'zosi YOKI premium).
   * Katta videolar uchun (getFile 20MB limitidan katta) yagona ishonchli yo'l.
   */
  async deliverToTelegram(userId: string, fileId: string): Promise<{ delivered: boolean }> {
    const { file, name } = await this.loadFileForUser(userId, fileId);
    if (file.deliverVia !== "telegram" || !file.telegramFileId) {
      throw new NotFoundException("Bu fayl Telegram orqali yetkazilmaydi");
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { telegramId: true },
    });
    const token = process.env.BOT_TOKEN;
    if (!user?.telegramId || !token) throw new ForbiddenException();
    const method =
      file.type === "audio" ? "sendAudio" : file.type === "image" ? "sendPhoto" : "sendVideo";
    const field = file.type === "audio" ? "audio" : file.type === "image" ? "photo" : "video";
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: user.telegramId,
        [field]: file.telegramFileId,
        caption: name,
      }),
    });
    const json = (await res.json()) as { ok: boolean; description?: string };
    if (!json.ok) throw new ForbiddenException(json.description ?? "Telegram yetkazib bo'lmadi");
    return { delivered: true };
  }

  /**
   * Signed URL beradi (JSON). Kirish (tier/demo) serverда tekshiriladi.
   * `stream=true` bilan chaqirilsa — `streamFile` ishlatiladi.
   */
  async getDownloadUrl(userId: string, fileId: string) {
    const { file } = await this.loadFileForUser(userId, fileId);
    if (!file.storageKey) {
      throw new NotFoundException("Fayl hali yuklanmagan");
    }
    return {
      fileId: file.id,
      type: file.type,
      sizeBytes: file.sizeBytes,
      url: this.storage.signedUrl(file.id, userId, SIGNED_URL_TTL),
      expiresIn: SIGNED_URL_TTL,
    };
  }

  /**
   * Signed token'ni tekshiradi + tier/demo kirishni qayta tekshiradi va faylni
   * `res` ga stream qiladi. Token/JWT ikkalasidan biri bo'lishi mumkin (guarded route).
   */
  async streamFile(
    userId: string,
    fileId: string,
    token: string | undefined,
    res: HttpResponseLike,
    rangeHeader?: string,
  ) {
    const secret = jwtSecret();
    if (!token || !verifyToken(fileId, userId, token, secret)) {
      throw new ForbiddenException("Token noto'g'ri yoki eskirgan");
    }
    const { file, name } = await this.loadFileForUser(userId, fileId);
    // [A4/O13] Fayl diskda mavjudligini header YUBORISHDAN OLDIN tekshiramiz:
    // yo'q bo'lsa toza 404 (500-alert spam'i emas). Real hajm HTTP uchun ham kerak.
    const realSize = file.storageKey ? await this.storage.size(file.storageKey) : null;
    if (realSize === null) {
      throw new NotFoundException("Fayl mavjud emas");
    }
    const mime =
      file.mimeType ??
      (file.type === "pdf"
        ? "application/pdf"
        : file.type === "audio"
          ? "audio/mpeg"
          : file.type === "video"
            ? "video/mp4"
            : file.type === "image"
              ? "image/jpeg"
              : "application/octet-stream");
    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(name)}"`);
    // [B4/O5] Range/206 — iOS Telegram WebView video/audio seek uchun MAJBURIY.
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "private, max-age=3600");

    const range = this.parseRange(rangeHeader, realSize);
    if (range === "invalid") {
      res.statusCode = 416; // Range Not Satisfiable
      res.setHeader("Content-Range", `bytes */${realSize}`);
      res.end();
      return;
    }

    const pipeWith = async (opts?: { start: number; end: number }) => {
      const stream = await this.storage.getStream(file.storageKey, opts);
      // [A4] Oqim xatosi (mijoz uzilishi / disk xatosi) jarayonni yiqitmasin.
      stream.on("error", () => res.destroy());
      res.on("close", () => stream.destroy());
      stream.pipe(res);
    };

    if (range) {
      res.statusCode = 206; // Partial Content
      res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${realSize}`);
      res.setHeader("Content-Length", String(range.end - range.start + 1));
      await pipeWith(range);
    } else {
      res.setHeader("Content-Length", String(realSize));
      await pipeWith();
    }
  }

  /** `Range: bytes=start-end` ni ajratadi. null=range yo'q, "invalid"=416. */
  private parseRange(
    header: string | undefined,
    size: number,
  ): { start: number; end: number } | null | "invalid" {
    if (!header) return null;
    const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    if (!m) return null; // noma'lum format — to'liq javob
    const hasStart = m[1] !== "";
    const hasEnd = m[2] !== "";
    if (!hasStart && !hasEnd) return "invalid";
    let start: number;
    let end: number;
    if (!hasStart) {
      // suffix: oxirgi N bayt
      const suffix = Number(m[2]);
      start = Math.max(0, size - suffix);
      end = size - 1;
    } else {
      start = Number(m[1]);
      end = hasEnd ? Number(m[2]) : size - 1;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
      return "invalid";
    }
    return { start, end: Math.min(end, size - 1) };
  }

  /** Faylni yuklaydi va foydalanuvchi kirishini (tier/demo) tekshiradi. */
  private async loadFileForUser(userId: string, fileId: string) {
    const user = await this.loadUser(userId);
    const seeInactive = this.canSeeInactive(user);
    const file = await this.prisma.materialFile.findFirst({
      // [B3/O1] Oddiy user uchun fayl → mavzu → modul zanjiri nashr etilgan bo'lishi shart.
      where: {
        id: fileId,
        isDeleted: false,
        ...(seeInactive
          ? {}
          : {
              topic: {
                isDeleted: false,
                isActive: true,
                module: { isDeleted: false, isActive: true },
              },
            }),
      },
      include: {
        translations: true,
        topic: { include: { module: true } },
      },
    });
    if (!file) throw new NotFoundException("Fayl topilmadi");
    // [gibrid] Kirish gate'i FAYL darajasida:
    //  - gate="channel" (video): admin YOKI premium YOKI kanal a'zosi — modul bepul bo'lsa
    //    ham video MAXSUS gated (bepul tier avtomatik ochmaydi).
    //  - gate="tier": mavjud modul tier gate'i (premium/free/demo).
    const isAdmin = user.role === "admin" || user.role === "superadmin";
    const allowed =
      file.gate === "channel"
        ? isAdmin || user.isPremium || (await this.telegramGate.isChannelMember(user.telegramId))
        : canAccessMaterial(file.topic.module, user);
    if (!allowed) {
      throw new ForbiddenException("Ushbu materialga kirish yopiq (premium yoki kanal a'zoligi)");
    }
    const name =
      file.translations.find((x) => x.lang === "uz")?.name ?? file.translations[0]?.name ?? file.id;
    return { file, name };
  }
}
