import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

interface UpdateUserDto {
  role?: string; // faqat superadmin o'zgartira oladi (controllerda tekshiriladi)
  isPremium?: boolean;
  isBlocked?: boolean;
}

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  // ─────────────── Foydalanuvchilar ───────────────
  /** Ro'yxat — qidiruv (ism/username/telegramId) + rol filtri + sahifalash. */
  async listUsers(opts: { search?: string; role?: string; page?: number; pageSize?: number }) {
    const page = Math.max(1, opts.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 20));
    const where = {
      ...(opts.role ? { role: opts.role } : {}),
      ...(opts.search
        ? {
            OR: [
              { fullName: { contains: opts.search } },
              { username: { contains: opts.search } },
              { telegramId: { contains: opts.search } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          telegramId: true,
          fullName: true,
          username: true,
          role: true,
          isPremium: true,
          isBlocked: true,
          createdAt: true,
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { rows, total, page, pageSize };
  }

  /**
   * Foydalanuvchini tahrirlash — `role` MAYDONI faqat `allowRoleChange=true`
   * (chaqiruvchi superadmin) bo'lsa qabul qilinadi — imtiyoz eskalatsiyasidan himoya.
   */
  async updateUser(id: string, dto: UpdateUserDto, allowRoleChange: boolean) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException("Foydalanuvchi topilmadi");
    if (dto.role && !allowRoleChange) {
      throw new ForbiddenException("Faqat superadmin rolni o'zgartira oladi");
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        role: allowRoleChange ? (dto.role ?? undefined) : undefined,
        isPremium: dto.isPremium ?? undefined,
        isBlocked: dto.isBlocked ?? undefined,
      },
      select: { id: true, role: true, isPremium: true, isBlocked: true },
    });
    return updated;
  }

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
