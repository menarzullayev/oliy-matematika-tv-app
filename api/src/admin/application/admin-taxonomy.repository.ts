/** Port of the admin modules and topics (one method per query of the old code). */

export const ADMIN_TAXONOMY_REPOSITORY = Symbol("ADMIN_TAXONOMY_REPOSITORY");

export interface ModuleListRow {
  id: string;
  category: string;
  isActive: boolean;
  translations: { lang: string; name: string }[];
  _count: { topics: number; tests: number };
}

export interface TopicListRow {
  id: string;
  moduleId: string;
  translations: { lang: string; name: string }[];
  _count: { questions: number };
}

export interface AdminTaxonomyRepository {
  listModules(): Promise<ModuleListRow[]>;
  listTopics(moduleId: string | undefined): Promise<TopicListRow[]>;
  findActiveModule(id: string): Promise<{ id: string } | null>;
  createTopic(input: {
    moduleId: string;
    order: number;
    translations: { lang: string; name: string }[];
  }): Promise<{ id: string }>;
  findActiveTopic(id: string): Promise<{ id: string } | null>;
  updateTopic(id: string, data: { order?: number; isActive?: boolean }): Promise<void>;
  upsertTopicTranslation(topicId: string, lang: string, name: string): Promise<void>;
  /** Soft-delete of the topic; the questions that point to it lose the topic, in one transaction. */
  softDeleteTopic(id: string): Promise<void>;
}
