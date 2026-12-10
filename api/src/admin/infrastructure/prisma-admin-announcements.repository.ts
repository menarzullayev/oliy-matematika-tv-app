import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  AdminAnnouncementsRepository,
  AnnouncementInput,
  AnnouncementListRow,
  AnnouncementUpdate,
} from "../application/admin-announcements.repository";

@Injectable()
export class PrismaAdminAnnouncementsRepository implements AdminAnnouncementsRepository {
  constructor(private readonly prisma: PrismaService) {}

  listAnnouncements(): Promise<AnnouncementListRow[]> {
    return this.prisma.announcement.findMany({
      where: { isDeleted: false },
      include: { translations: true },
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
    });
  }

  createAnnouncement(input: AnnouncementInput) {
    return this.prisma.announcement.create({
      data: {
        order: input.order,
        isActive: input.isActive,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        translations: { create: input.translations },
      },
    });
  }

  findActiveAnnouncement(id: string) {
    return this.prisma.announcement.findFirst({ where: { id, isDeleted: false } });
  }

  async updateAnnouncement(id: string, data: AnnouncementUpdate) {
    await this.prisma.announcement.update({
      where: { id },
      data: {
        order: data.order,
        isActive: data.isActive,
        startsAt: data.startsAt,
        endsAt: data.endsAt,
      },
    });
  }

  async upsertAnnouncementTranslation(
    id: string,
    t: { lang: string; title: string; body: string | null },
  ) {
    await this.prisma.announcementTranslation.upsert({
      where: { announcementId_lang: { announcementId: id, lang: t.lang } },
      create: { announcementId: id, lang: t.lang, title: t.title, body: t.body },
      update: { title: t.title, body: t.body },
    });
  }

  async softDeleteAnnouncement(id: string) {
    await this.prisma.announcement.update({
      where: { id },
      data: { isDeleted: true, isActive: false },
    });
  }
}
