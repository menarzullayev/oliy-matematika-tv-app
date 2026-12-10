import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  ADMIN_COLLECTIONS_REPOSITORY,
  type AdminCollectionsRepository,
  type CollectionTranslationInput,
} from "./admin-collections.repository";

export interface CreateCollectionDto {
  order?: number;
  translations: CollectionTranslationInput[];
  testIds?: string[];
}

export interface UpdateCollectionDto {
  order?: number;
  isActive?: boolean;
  testIds?: string[]; // berilsa — to'plam ichidagi testlar TO'LIQ shu ro'yxatga almashtiriladi
}

/** Admin test collections. */
@Injectable()
export class AdminCollectionsService {
  constructor(
    @Inject(ADMIN_COLLECTIONS_REPOSITORY) private readonly repo: AdminCollectionsRepository,
  ) {}

  async createCollection(dto: CreateCollectionDto) {
    return this.repo.createCollection({
      order: dto.order ?? 0,
      translations: dto.translations,
      testIds: dto.testIds ?? [],
    });
  }

  async listCollectionsAdmin() {
    const rows = await this.repo.listCollections();
    return rows.map((c) => ({
      id: c.id,
      title: c.translations.find((x) => x.lang === "uz")?.title ?? c.translations[0]?.title ?? "",
      testCount: c._count.items,
      isActive: c.isActive,
    }));
  }

  async updateCollection(id: string, dto: UpdateCollectionDto) {
    const c = await this.repo.findCollection(id);
    if (!c) throw new NotFoundException("To'plam topilmadi");
    await this.repo.updateCollection(id, {
      order: dto.order ?? undefined,
      isActive: dto.isActive ?? undefined,
    });
    if (dto.testIds) await this.repo.replaceItems(id, dto.testIds);
    return { id, updated: true };
  }

  async softDeleteCollection(id: string) {
    const c = await this.repo.findCollection(id);
    if (!c) throw new NotFoundException("To'plam topilmadi");
    await this.repo.softDeleteCollection(id, new Date());
    return { id, deleted: true };
  }
}
