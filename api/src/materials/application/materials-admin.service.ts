import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { STORAGE_PROVIDER, StorageProvider } from "../storage/storage.provider";
import { LocalStorageProvider } from "../storage/local-storage.provider";

interface TrIn {
  lang: string;
  name: string;
  description?: string;
}

interface CreateModuleDto {
  category: string;
  order?: number;
  tier?: string;
  isPremium?: boolean;
  isDemo?: boolean;
  translations: TrIn[];
  topics?: {
    order?: number;
    translations: { lang: string; name: string }[];
  }[];
}

interface UpdateModuleDto {
  category?: string;
  order?: number;
  tier?: string;
  isPremium?: boolean;
  isDemo?: boolean;
  isActive?: boolean;
  translations?: TrIn[]; // [B8/O2] ko'p tilli nom/tavsif tahriri (upsert)
}

interface UploadDto {
  type: string; // pdf | audio | video
  order?: number;
  ext?: string;
  mime?: string;
  base64: string; // fayl mazmuni (base64)
  translations: { lang: string; name: string }[];
}

interface RegisterTelegramDto {
  type: string; // video | audio | image (Telegram file_id orqali)
  fileId: string; // Telegram file_id (bot qaytargan)
  gate?: string; // channel (default) | tier
  mime?: string;
  order?: number;
  translations: { lang: string; name: string }[];
}

const ALLOWED_TYPES = ["pdf", "audio", "video", "image"];
const MAX_BYTES = Number(process.env.MATERIAL_MAX_BYTES ?? 10 * 1024 * 1024); // 10MB

/**
 * [B2/O3] Tier — yagona haqiqat manbai; isDemo/isPremium undan HOSILA qilinadi.
 * Ilgari UI faqat tier ("demo"/"standart"/"pro") yuborardi, service esa flag'larni
 * o'rnatmasdi → "Demo" modul premium'ga qulflanardi (canAccessMaterial demo'ni
 * `isDemo` bo'yicha ochadi). Endi tier'dan aniq hosila.
 */
function deriveFlags(tier: string | undefined): {
  tier: string;
  isDemo: boolean;
  isPremium: boolean;
} {
  const t = tier ?? "free";
  return {
    tier: t,
    isDemo: t === "demo",
    isPremium: t === "standart" || t === "pro" || t === "premium",
  };
}

@Injectable()
export class MaterialsAdminService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  async createModule(dto: CreateModuleDto) {
    const flags = deriveFlags(dto.tier);
    const module = await this.prisma.materialModule.create({
      data: {
        category: dto.category,
        order: dto.order ?? 0,
        tier: flags.tier,
        isPremium: flags.isPremium,
        isDemo: flags.isDemo,
        translations: { create: dto.translations },
        topics: {
          create: (dto.topics ?? []).map((t, ti) => ({
            order: t.order ?? ti + 1,
            translations: { create: t.translations },
          })),
        },
      },
      include: { _count: { select: { topics: true } } },
    });
    return { id: module.id, topicsCount: module._count.topics };
  }

  async listModules() {
    const modules = await this.prisma.materialModule.findMany({
      where: { isDeleted: false },
      include: { translations: true, _count: { select: { topics: true } } },
      orderBy: { order: "asc" },
    });
    return modules.map((m) => ({
      id: m.id,
      name: m.translations.find((x) => x.lang === "uz")?.name ?? m.translations[0]?.name ?? "",
      category: m.category,
      tier: m.tier,
      isPremium: m.isPremium,
      isDemo: m.isDemo,
      topicsCount: m._count.topics,
    }));
  }

  async updateModule(id: string, dto: UpdateModuleDto) {
    const module = await this.prisma.materialModule.findUnique({ where: { id } });
    if (!module) throw new NotFoundException("Material moduli topilmadi");
    // [B2/O3] tier berilsa — isDemo/isPremium ni undan qayta hosila qilamiz.
    const flags = dto.tier !== undefined ? deriveFlags(dto.tier) : null;
    const updated = await this.prisma.materialModule.update({
      where: { id },
      data: {
        category: dto.category ?? undefined,
        order: dto.order ?? undefined,
        tier: flags?.tier ?? undefined,
        isPremium: flags ? flags.isPremium : (dto.isPremium ?? undefined),
        isDemo: flags ? flags.isDemo : (dto.isDemo ?? undefined),
        isActive: dto.isActive ?? undefined,
      },
    });
    // [B8/O2] Tarjimalar upsert (uz tuzatiladi + ru/en/kk qo'shiladi).
    for (const trn of dto.translations ?? []) {
      if (!trn.lang || !trn.name?.trim()) continue;
      await this.prisma.materialModuleTranslation.upsert({
        where: { moduleId_lang: { moduleId: id, lang: trn.lang } },
        create: {
          moduleId: id,
          lang: trn.lang,
          name: trn.name.trim(),
          description: trn.description?.trim() ?? "",
        },
        update: { name: trn.name.trim(), description: trn.description?.trim() ?? undefined },
      });
    }
    return { id: updated.id, updated: true };
  }

  async softDeleteModule(id: string) {
    const module = await this.prisma.materialModule.findUnique({ where: { id } });
    if (!module) throw new NotFoundException("Material moduli topilmadi");
    // [B3/O1] Kaskad: modul o'chsa mavzu+fayllar ham soft-delete bo'ladi va
    // fayllarning fizik baytlari storage'dan olib tashlanadi (orfan qolmasin).
    const files = await this.prisma.materialFile.findMany({
      where: { topic: { moduleId: id }, isDeleted: false },
      select: { id: true, storageKey: true },
    });
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.materialFile.updateMany({
        where: { topic: { moduleId: id }, isDeleted: false },
        data: { isDeleted: true, deletedAt: now },
      }),
      this.prisma.materialTopic.updateMany({
        where: { moduleId: id, isDeleted: false },
        data: { isDeleted: true, deletedAt: now },
      }),
      this.prisma.materialModule.update({
        where: { id },
        data: { isDeleted: true, deletedAt: now },
      }),
    ]);
    for (const f of files) {
      if (f.storageKey) await this.storage.delete(f.storageKey).catch(() => {});
    }
    return { id, deleted: true };
  }

  // ─────────────── Mavzu (nested) ───────────────
  async createTopic(
    moduleId: string,
    dto: { order?: number; translations: { lang: string; name: string }[] },
  ) {
    const module = await this.prisma.materialModule.findFirst({
      where: { id: moduleId, isDeleted: false },
    });
    if (!module) throw new NotFoundException("Material moduli topilmadi");
    const topic = await this.prisma.materialTopic.create({
      data: {
        moduleId,
        order: dto.order ?? 0,
        translations: { create: dto.translations },
      },
    });
    return { id: topic.id, moduleId };
  }

  async softDeleteTopic(id: string) {
    const topic = await this.prisma.materialTopic.findUnique({ where: { id } });
    if (!topic) throw new NotFoundException("Mavzu topilmadi");
    // [B3/O1] Kaskad: mavzu o'chsa fayllari ham soft-delete + storage tozalash.
    const files = await this.prisma.materialFile.findMany({
      where: { topicId: id, isDeleted: false },
      select: { id: true, storageKey: true },
    });
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.materialFile.updateMany({
        where: { topicId: id, isDeleted: false },
        data: { isDeleted: true, deletedAt: now },
      }),
      this.prisma.materialTopic.update({
        where: { id },
        data: { isDeleted: true, deletedAt: now },
      }),
    ]);
    for (const f of files) {
      if (f.storageKey) await this.storage.delete(f.storageKey).catch(() => {});
    }
    return { id, deleted: true };
  }

  // ─────────────── Fayl yuklash ───────────────
  /** Mavzuga fayl yuklaydi (base64 body) — StorageProvider orqali saqlaydi. */
  async upload(topicId: string, dto: UploadDto) {
    const topic = await this.prisma.materialTopic.findFirst({
      where: { id: topicId, isDeleted: false },
    });
    if (!topic) throw new NotFoundException("Mavzu topilmadi");
    if (!ALLOWED_TYPES.includes(dto.type)) {
      throw new BadRequestException("type: pdf | audio | video | image bo'lishi kerak");
    }
    if (!dto.base64) throw new BadRequestException("base64: fayl mazmuni yo'q");

    const buffer = Buffer.from(dto.base64, "base64");
    if (buffer.length === 0) throw new BadRequestException("Fayl bo'sh");
    if (buffer.length > MAX_BYTES) {
      throw new BadRequestException(`Fayl juda katta (max ${MAX_BYTES} bayt)`);
    }

    const count = await this.prisma.materialFile.count({
      where: { topicId, isDeleted: false },
    });
    // [A5/O11] Atomik: id'ni OLDIN generatsiya qilamiz, faylni storage'ga yozamiz,
    // faqat SHUNDAN KEYIN to'la (storageKey bilan) DB yozuvini yaratamiz. Aks holda
    // put xato bersa `storageKey=""` orfan yozuv "mavjud" ko'rinardi va getStream
    // root katalogini ochib jarayonni yiqitardi.
    const fileId = randomUUID();
    const ext =
      dto.ext ??
      (dto.type === "pdf"
        ? "pdf"
        : dto.type === "audio"
          ? "mp3"
          : dto.type === "image"
            ? "jpg"
            : "mp4");
    const key = LocalStorageProvider.buildKey(topicId, fileId, ext);
    await this.storage.put(key, buffer, dto.mime);
    try {
      const file = await this.prisma.materialFile.create({
        data: {
          id: fileId,
          topicId,
          type: dto.type,
          storageKey: key,
          sizeBytes: buffer.length,
          mimeType: dto.mime ?? null,
          order: dto.order ?? count + 1,
          translations: { create: dto.translations },
        },
      });
      return { id: file.id, topicId, type: file.type, sizeBytes: file.sizeBytes, storageKey: key };
    } catch (e) {
      // DB yozuvi bo'lmasa yozilgan bayt orfan qolmasin.
      await this.storage.delete(key).catch(() => {});
      throw e;
    }
  }

  /**
   * [gibrid] Telegram file_id'ni ro'yxatga oladi (katta video/media — o'z serverimizda
   * saqlamasdan). Admin media'ni botga yuboradi → bot file_id'ni qaytaradi → admin shu
   * yerga joylaydi. deliverVia="telegram"; default gate="channel" (kanal a'zosi YOKI premium).
   */
  async registerTelegram(topicId: string, dto: RegisterTelegramDto) {
    const topic = await this.prisma.materialTopic.findFirst({
      where: { id: topicId, isDeleted: false },
    });
    if (!topic) throw new NotFoundException("Mavzu topilmadi");
    if (!ALLOWED_TYPES.includes(dto.type)) {
      throw new BadRequestException("type: pdf | audio | video | image bo'lishi kerak");
    }
    if (!dto.fileId?.trim()) throw new BadRequestException("fileId: Telegram file_id yo'q");

    const count = await this.prisma.materialFile.count({ where: { topicId, isDeleted: false } });
    const file = await this.prisma.materialFile.create({
      data: {
        topicId,
        type: dto.type,
        storageKey: "", // Telegram — o'z serverimizda saqlanmaydi
        telegramFileId: dto.fileId.trim(),
        deliverVia: "telegram",
        gate: dto.gate === "tier" ? "tier" : "channel", // default: channel (kanal a'zosi YOKI premium)
        sizeBytes: 0,
        mimeType: dto.mime ?? null,
        order: dto.order ?? count + 1,
        translations: { create: dto.translations },
      },
    });
    return { id: file.id, topicId, type: file.type, deliverVia: "telegram", gate: file.gate };
  }

  async softDeleteFile(id: string) {
    const file = await this.prisma.materialFile.findUnique({ where: { id } });
    if (!file) throw new NotFoundException("Fayl topilmadi");
    await this.prisma.materialFile.update({
      where: { id },
      data: { isDeleted: true, deletedAt: new Date() },
    });
    if (file.storageKey) await this.storage.delete(file.storageKey);
    return { id, deleted: true };
  }
}
