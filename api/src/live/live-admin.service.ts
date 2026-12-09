import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

interface CreateLiveTestDto {
  scheduledTime?: string;
  questionIds?: string[];
  timeLimitMinutes?: number;
  perQuestionSeconds?: number;
  basePoints?: number;
  tier?: string;
  isPremium?: boolean;
  translations: { lang: string; name: string; description?: string }[];
}

interface UpdateLiveTestDto {
  scheduledTime?: string | null;
  questionIds?: string[];
  timeLimitMinutes?: number;
  perQuestionSeconds?: number | null;
  basePoints?: number;
  tier?: string;
  isPremium?: boolean;
  isActive?: boolean;
}

@Injectable()
export class LiveAdminService {
  constructor(private readonly prisma: PrismaService) {}

  async createLiveTest(dto: CreateLiveTestDto) {
    const lt = await this.prisma.liveTest.create({
      data: {
        scheduledTime: dto.scheduledTime ? new Date(dto.scheduledTime) : null,
        questionIds: JSON.stringify(dto.questionIds ?? []),
        timeLimitMinutes: dto.timeLimitMinutes ?? 0,
        perQuestionSeconds: dto.perQuestionSeconds ?? null,
        basePoints: dto.basePoints ?? 100,
        tier: dto.tier ?? "free",
        isPremium: dto.isPremium ?? false,
        translations: { create: dto.translations },
      },
    });
    return { id: lt.id, questionCount: (dto.questionIds ?? []).length };
  }

  async listLiveTests() {
    const rows = await this.prisma.liveTest.findMany({
      where: { isDeleted: false },
      include: { translations: true, _count: { select: { sessions: true } } },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((t) => {
      let questionCount = 0;
      try {
        const ids = JSON.parse(t.questionIds) as unknown;
        questionCount = Array.isArray(ids) ? ids.length : 0;
      } catch {
        questionCount = 0;
      }
      return {
        id: t.id,
        name: t.translations.find((x) => x.lang === "uz")?.name ?? t.translations[0]?.name ?? "",
        scheduledTime: t.scheduledTime,
        tier: t.tier,
        isPremium: t.isPremium,
        isActive: t.isActive,
        questionCount,
        sessionCount: t._count.sessions,
      };
    });
  }

  async updateLiveTest(id: string, dto: UpdateLiveTestDto) {
    const lt = await this.prisma.liveTest.findUnique({ where: { id } });
    if (!lt) throw new NotFoundException("Jonli test topilmadi");
    const updated = await this.prisma.liveTest.update({
      where: { id },
      data: {
        scheduledTime:
          dto.scheduledTime === undefined
            ? undefined
            : dto.scheduledTime === null
              ? null
              : new Date(dto.scheduledTime),
        questionIds: dto.questionIds === undefined ? undefined : JSON.stringify(dto.questionIds),
        timeLimitMinutes: dto.timeLimitMinutes ?? undefined,
        perQuestionSeconds:
          dto.perQuestionSeconds === undefined ? undefined : dto.perQuestionSeconds,
        basePoints: dto.basePoints ?? undefined,
        tier: dto.tier ?? undefined,
        isPremium: dto.isPremium ?? undefined,
        isActive: dto.isActive ?? undefined,
      },
    });
    return { id: updated.id, updated: true };
  }

  async softDeleteLiveTest(id: string) {
    const lt = await this.prisma.liveTest.findUnique({ where: { id } });
    if (!lt) throw new NotFoundException("Jonli test topilmadi");
    await this.prisma.liveTest.update({
      where: { id },
      data: { isDeleted: true, deletedAt: new Date() },
    });
    return { id, deleted: true };
  }
}
