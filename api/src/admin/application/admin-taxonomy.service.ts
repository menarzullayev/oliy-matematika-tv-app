import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  ADMIN_TAXONOMY_REPOSITORY,
  type AdminTaxonomyRepository,
} from "./admin-taxonomy.repository";

/** Admin modules and topics (the writing layer for test and question forms). */
@Injectable()
export class AdminTaxonomyService {
  constructor(@Inject(ADMIN_TAXONOMY_REPOSITORY) private readonly repo: AdminTaxonomyRepository) {}

  /** Test/savol formalarida tanlash uchun faol modullar. */
  async listModules() {
    const rows = await this.repo.listModules();
    return rows.map((m) => ({
      id: m.id,
      name: m.translations.find((x) => x.lang === "uz")?.name ?? m.translations[0]?.name ?? "",
      category: m.category,
      isActive: m.isActive,
      topicCount: m._count.topics,
      testCount: m._count.tests,
    }));
  }

  /** Modul mavzulari — savolga topicId biriktirish uchun. */
  async listTopics(moduleId?: string) {
    const rows = await this.repo.listTopics(moduleId || undefined);
    return rows.map((t) => ({
      id: t.id,
      moduleId: t.moduleId,
      name: t.translations.find((x) => x.lang === "uz")?.name ?? t.translations[0]?.name ?? "",
      questionCount: t._count.questions,
    }));
  }

  async createTopic(dto: {
    moduleId: string;
    order?: number;
    translations: { lang: string; name: string }[];
  }) {
    const m = await this.repo.findActiveModule(dto.moduleId);
    if (!m) throw new NotFoundException("Modul topilmadi");
    const t = await this.repo.createTopic({
      moduleId: dto.moduleId,
      order: dto.order ?? 0,
      translations: dto.translations,
    });
    return { id: t.id };
  }

  async updateTopic(
    id: string,
    dto: { order?: number; isActive?: boolean; translations?: { lang: string; name: string }[] },
  ) {
    const t = await this.repo.findActiveTopic(id);
    if (!t) throw new NotFoundException("Mavzu topilmadi");
    await this.repo.updateTopic(id, {
      order: dto.order ?? undefined,
      isActive: dto.isActive ?? undefined,
    });
    for (const tr2 of dto.translations ?? []) {
      await this.repo.upsertTopicTranslation(id, tr2.lang, tr2.name);
    }
    return { id, updated: true };
  }

  /** Soft-delete: savollardagi topicId uziladi (fabrikatsiya emas — halol bo'sh). */
  async deleteTopic(id: string) {
    const t = await this.repo.findActiveTopic(id);
    if (!t) throw new NotFoundException("Mavzu topilmadi");
    await this.repo.softDeleteTopic(id);
    return { id, deleted: true };
  }
}
