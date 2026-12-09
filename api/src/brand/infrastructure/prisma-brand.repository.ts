import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { BrandAssetRow, BrandRepository } from "../application/brand.repository";

/** Prisma adapter of the brand port. Returns Prisma rows as they are; select and orderBy stay as before. */
@Injectable()
export class PrismaBrandRepository implements BrandRepository {
  constructor(private readonly prisma: PrismaService) {}

  listActiveOfficial() {
    return this.prisma.brandAsset.findMany({
      where: { active: true },
      orderBy: { createdAt: "asc" },
      select: { kind: true, handle: true, title: true },
    });
  }

  listActiveForVerify(): Promise<BrandAssetRow[]> {
    return this.prisma.brandAsset.findMany({ where: { active: true } });
  }

  findByHandle(handle: string): Promise<BrandAssetRow | null> {
    return this.prisma.brandAsset.findUnique({ where: { handle } });
  }

  create(input: { kind: string; handle: string; title: string }): Promise<BrandAssetRow> {
    return this.prisma.brandAsset.create({ data: input });
  }

  async setActive(id: string, active: boolean): Promise<number> {
    const r = await this.prisma.brandAsset.updateMany({ where: { id }, data: { active } });
    return r.count;
  }

  listAll(): Promise<BrandAssetRow[]> {
    return this.prisma.brandAsset.findMany({ orderBy: { createdAt: "asc" } });
  }
}
