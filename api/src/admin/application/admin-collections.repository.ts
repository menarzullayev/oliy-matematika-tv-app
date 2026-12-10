/** Port of the admin test collections (test-collections): one method per query of the old code. */

export const ADMIN_COLLECTIONS_REPOSITORY = Symbol("ADMIN_COLLECTIONS_REPOSITORY");

export interface CollectionTranslationInput {
  lang: string;
  title: string;
  description?: string;
}

export interface CollectionListRow {
  id: string;
  translations: { lang: string; title: string }[];
  isActive: boolean;
  _count: { items: number };
}

export interface AdminCollectionsRepository {
  createCollection(input: {
    order: number;
    translations: CollectionTranslationInput[];
    testIds: string[];
  }): Promise<{ id: string; testCount: number }>;
  listCollections(): Promise<CollectionListRow[]>;
  findCollection(id: string): Promise<{ id: string } | null>;
  updateCollection(id: string, data: { order?: number; isActive?: boolean }): Promise<void>;
  /** Replaces every item of the collection with `testIds` in order (delete, then create), as before. */
  replaceItems(collectionId: string, testIds: string[]): Promise<void>;
  softDeleteCollection(id: string, deletedAt: Date): Promise<void>;
}
