import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  // ─────────────── [№21] E'lonlar CRUD ───────────────
  async listAnnouncements() {
    const rows = await this.prisma.announcement.findMany({
      where: { isDeleted: false },
      include: { translations: true },
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
    });
    return rows.map((a) => ({
      id: a.id,
      isActive: a.isActive,
      order: a.order,
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      title: a.translations.find((x) => x.lang === "uz")?.title ?? a.translations[0]?.title ?? "",
      body: a.translations.find((x) => x.lang === "uz")?.body ?? a.translations[0]?.body ?? null,
    }));
  }

  async createAnnouncement(dto: {
    order?: number;
    isActive?: boolean;
    startsAt?: string | null;
    endsAt?: string | null;
    translations: { lang: string; title: string; body?: string | null }[];
  }) {
    const a = await this.prisma.announcement.create({
      data: {
        order: dto.order ?? 0,
        isActive: dto.isActive ?? true,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        translations: {
          create: dto.translations.map((tr2) => ({
            lang: tr2.lang,
            title: tr2.title,
            body: tr2.body ?? null,
          })),
        },
      },
    });
    return { id: a.id };
  }

  async updateAnnouncement(
    id: string,
    dto: {
      order?: number;
      isActive?: boolean;
      startsAt?: string | null;
      endsAt?: string | null;
      translations?: { lang: string; title: string; body?: string | null }[];
    },
  ) {
    const a = await this.prisma.announcement.findFirst({ where: { id, isDeleted: false } });
    if (!a) throw new NotFoundException("E'lon topilmadi");
    await this.prisma.announcement.update({
      where: { id },
      data: {
        order: dto.order ?? undefined,
        isActive: dto.isActive ?? undefined,
        startsAt:
          dto.startsAt !== undefined ? (dto.startsAt ? new Date(dto.startsAt) : null) : undefined,
        endsAt: dto.endsAt !== undefined ? (dto.endsAt ? new Date(dto.endsAt) : null) : undefined,
      },
    });
    for (const tr2 of dto.translations ?? []) {
      await this.prisma.announcementTranslation.upsert({
        where: { announcementId_lang: { announcementId: id, lang: tr2.lang } },
        create: { announcementId: id, lang: tr2.lang, title: tr2.title, body: tr2.body ?? null },
        update: { title: tr2.title, body: tr2.body ?? null },
      });
    }
    return { id, updated: true };
  }

  async deleteAnnouncement(id: string) {
    const a = await this.prisma.announcement.findFirst({ where: { id, isDeleted: false } });
    if (!a) throw new NotFoundException("E'lon topilmadi");
    await this.prisma.announcement.update({
      where: { id },
      data: { isDeleted: true, isActive: false },
    });
    return { id, deleted: true };
  }
}
