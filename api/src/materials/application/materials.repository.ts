import type { Readable } from "stream";

/**
 * Port of the materials feature. The Prisma adapter is bound in materials.module.ts.
 * Two more tokens sit in this file: the file store (StorageProvider and signed tokens) and the Telegram channel check.
 */
export const MATERIALS_REPOSITORY = Symbol("MATERIALS_REPOSITORY");
export const MATERIALS_FILES = Symbol("MATERIALS_FILES");
export const MATERIALS_CHANNEL = Symbol("MATERIALS_CHANNEL");

/** Write inputs: the exact shapes the admin and upload services build. The adapter passes them to Prisma unchanged. */
export interface MaterialTranslationInput {
  lang: string;
  name: string;
  description?: string | null;
}
export interface MaterialModuleCreateInput {
  category: string;
  order: number;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  translations: { create: MaterialTranslationInput[] };
  topics: {
    create: { order: number; translations: { create: { lang: string; name: string }[] } }[];
  };
}
export interface MaterialModuleUpdateInput {
  category?: string;
  order?: number;
  tier?: string;
  isPremium?: boolean;
  isDemo?: boolean;
  isActive?: boolean;
}
export interface MaterialModuleTranslationCreateInput {
  moduleId: string;
  lang: string;
  name: string;
  description: string;
}
export interface MaterialModuleTranslationUpdateInput {
  name: string;
  description?: string;
}
export interface MaterialTopicCreateInput {
  moduleId: string;
  order: number;
  translations: { create: { lang: string; name: string }[] };
}
export interface MaterialFileCreateInput {
  id?: string;
  topicId: string;
  type: string;
  storageKey: string;
  telegramFileId?: string;
  deliverVia?: string;
  gate?: string;
  sizeBytes: number;
  mimeType: string | null;
  order: number;
  translations: { create: { lang: string; name: string }[] };
}

export interface MaterialsUserRow {
  isPremium: boolean;
  role: string;
  telegramId: string;
}

export interface MaterialsRepository {
  findUser(userId: string): Promise<(MaterialsUserRow & { id: string }) | null>;
  findUserTelegramId(userId: string): Promise<{ telegramId: string } | null>;
  /** Modules that are active and not deleted, with translations and topic file counts (as in list()). */
  listActiveModules(): Promise<ModuleListRow[]>;
  /** One module for a user (active only, unless seeInactive), with translations and topics (file counts). */
  findModuleForUser(id: string, seeInactive: boolean): Promise<ModuleDetailRow | null>;
  /** One topic for a user (module must be active unless seeInactive), with translations, module and files. */
  findTopicForUser(id: string, seeInactive: boolean): Promise<TopicDetailRow | null>;
  /** One file for a user (topic and module chain active unless seeInactive), with translations and topic.module. */
  findFileForUser(id: string, seeInactive: boolean): Promise<FileDetailRow | null>;

  listModulesAdmin(): Promise<AdminModuleRow[]>;
  createModule(
    data: MaterialModuleCreateInput,
  ): Promise<{ id: string; _count: { topics: number } }>;
  findModule(id: string): Promise<{ id: string } | null>;
  findModuleNotDeleted(id: string): Promise<{ id: string } | null>;
  updateModule(id: string, data: MaterialModuleUpdateInput): Promise<{ id: string }>;
  upsertModuleTranslation(
    moduleId: string,
    lang: string,
    create: MaterialModuleTranslationCreateInput,
    update: MaterialModuleTranslationUpdateInput,
  ): Promise<unknown>;
  /** Soft-deletes the module, its topics and their files in one transaction; returns the files (id, storageKey) read before. */
  softDeleteModuleCascade(
    id: string,
    now: Date,
  ): Promise<{ id: string; storageKey: string | null }[]>;
  createTopic(data: MaterialTopicCreateInput): Promise<{ id: string }>;
  findTopic(id: string): Promise<{ id: string } | null>;
  findTopicNotDeleted(id: string): Promise<{ id: string } | null>;
  /** Soft-deletes the topic and its files in one transaction; returns the files read before. */
  softDeleteTopicCascade(
    id: string,
    now: Date,
  ): Promise<{ id: string; storageKey: string | null }[]>;
  countActiveFiles(topicId: string): Promise<number>;
  createFile(
    data: MaterialFileCreateInput,
  ): Promise<{ id: string; type: string; sizeBytes: number; gate: string }>;
  findFile(id: string): Promise<{ id: string; storageKey: string | null } | null>;
  softDeleteFile(id: string, now: Date): Promise<void>;
}

export interface MaterialsFiles {
  /** Storage key for a new upload (topic folder, file id and a safe extension). */
  newKey(topicId: string, fileId: string, ext: string): string;
  put(key: string, buffer: Buffer, mime?: string): Promise<void>;
  delete(key: string): Promise<void>;
  getStream(key: string, range?: { start: number; end: number }): Promise<Readable>;
  size(key: string): Promise<number | null>;
  signedUrl(id: string, userId: string, ttlSec: number): string;
  /** Checks a signed download token for a file and a user (secret from the caller). */
  verifyToken(fileId: string, userId: string, token: string, secret: string): boolean;
}

export interface MaterialsChannel {
  /** Channel membership through the bot (creator, administrator, member); false when not configured or on error. */
  isChannelMember(telegramId: string | null | undefined): Promise<boolean>;
}

export interface ModuleListRow {
  id: string;
  category: string;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  order: number;
  translations: { lang: string; name: string; description: string | null }[];
  topics: { _count: { files: number } }[];
}

export interface ModuleDetailRow {
  id: string;
  category: string;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  translations: { lang: string; name: string; description: string | null }[];
  topics: {
    id: string;
    order: number;
    translations: { lang: string; name: string }[];
    _count: { files: number };
  }[];
}

export interface AdminModuleRow {
  id: string;
  category: string;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  translations: { lang: string; name: string }[];
  _count: { topics: number };
}

export interface FileRow {
  id: string;
  topicId: string;
  type: string;
  storageKey: string;
  telegramFileId: string | null;
  deliverVia: string;
  gate: string;
  sizeBytes: number;
  mimeType: string | null;
  order: number;
  isDeleted: boolean;
  translations: { lang: string; name: string }[];
}

export interface FileDetailRow extends FileRow {
  topic: {
    moduleId: string;
    module: { tier: string; isPremium: boolean; isDemo: boolean };
  };
}

export interface TopicDetailRow {
  id: string;
  moduleId: string;
  order: number;
  translations: { lang: string; name: string }[];
  module: { tier: string; isPremium: boolean; isDemo: boolean };
  files: (FileRow & { translations: { lang: string; name: string }[] })[];
}
