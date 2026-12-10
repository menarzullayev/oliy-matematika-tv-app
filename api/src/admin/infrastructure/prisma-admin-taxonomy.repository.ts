import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  AdminTaxonomyRepository,
  ModuleListRow,
  TopicListRow,
} from "../application/admin-taxonomy.repository";

@Injectable()
export class PrismaAdminTaxonomyRepository implements AdminTaxonomyRepository {
  constructor(private readonly prisma: PrismaService) {}

  listModules(): Promise<ModuleListRow[]> {
    return this.prisma.module.findMany({
      where: { isDeleted: false },
      include: { translations: true, _count: { select: { topics: true, tests: true } } },
      orderBy: { order: "asc" },
    });
  }

  listTopics(moduleId: string | undefined): Promise<TopicListRow[]> {
    return this.prisma.topic.findMany({
      where: { isDeleted: false, ...(moduleId ? { moduleId } : {}) },
      include: { translations: true, _count: { select: { questions: true } } },
      orderBy: { order: "asc" },
    });
  }

  findActiveModule(id: string) {
    return this.prisma.module.findFirst({ where: { id, isDeleted: false } });
  }

  createTopic(input: {
    moduleId: string;
    order: number;
    translations: { lang: string; name: string }[];
  }) {
    return this.prisma.topic.create({
      data: {
        moduleId: input.moduleId,
        order: input.order,
        translations: { create: input.translations },
      },
    });
  }

  findActiveTopic(id: string) {
    return this.prisma.topic.findFirst({ where: { id, isDeleted: false } });
  }

  async updateTopic(id: string, data: { order?: number; isActive?: boolean }) {
    await this.prisma.topic.update({
      where: { id },
      data: { order: data.order, isActive: data.isActive },
    });
  }

  async upsertTopicTranslation(topicId: string, lang: string, name: string) {
    await this.prisma.topicTranslation.upsert({
      where: { topicId_lang: { topicId, lang } },
      create: { topicId, lang, name },
      update: { name },
    });
  }

  async softDeleteTopic(id: string) {
    await this.prisma.$transaction([
      this.prisma.question.updateMany({ where: { topicId: id }, data: { topicId: null } }),
      this.prisma.topic.update({ where: { id }, data: { isDeleted: true, isActive: false } }),
    ]);
  }
}
