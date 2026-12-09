/** Port of the brand feature. The Prisma adapter is bound in brand.module.ts. */
export const BRAND_REPOSITORY = Symbol("BRAND_REPOSITORY");

export interface BrandAssetRow {
  id: string;
  kind: string;
  handle: string;
  title: string;
  active: boolean;
  createdAt: Date;
}

export interface BrandRepository {
  /** Active assets, public select (kind, handle, title), oldest first. */
  listActiveOfficial(): Promise<Pick<BrandAssetRow, "kind" | "handle" | "title">[]>;
  listActiveForVerify(): Promise<BrandAssetRow[]>;
  findByHandle(handle: string): Promise<BrandAssetRow | null>;
  create(input: { kind: string; handle: string; title: string }): Promise<BrandAssetRow>;
  /** Number of rows changed (0 when the id does not exist). */
  setActive(id: string, active: boolean): Promise<number>;
  listAll(): Promise<BrandAssetRow[]>;
}
