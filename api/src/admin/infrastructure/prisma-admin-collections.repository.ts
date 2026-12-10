import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  AdminCollectionsRepository,
  CollectionListRow,
} from "../application/admin-collections.repository";

@Injectable()
export class PrismaAdminCollectionsRepository implements AdminCollectionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createCollection(input: {
    order: number;
    translations: { lang: string; title: string; description?: string }[];
    testIds: string[];
  }) {
    const c = await this.prisma.testCollection.create({
      data: {
        order: input.order,
        translations: { create: input.translations },
        items: input.testIds.length
          ? { create: input.testIds.map((testId, i) => ({ testId, order: i + 1 })) }
          : undefined,
      },
      include: { _count: { select: { items: true } } },
    });
    return { id: c.id, testCount: c._count.items };
  }

  listCollections(): Promise<CollectionListRow[]> {
    return this.prisma.testCollection.findMany({
      where: { isDeleted: false },
      include: { translations: true, _count: { select: { items: true } } },
      orderBy: { order: "asc" },
    });
  }

  findCollection(id: string) {
    return this.prisma.testCollection.findUnique({ where: { id } });
  }

  async updateCollection(id: string, data: { order?: number; isActive?: boolean }) {
    await this.prisma.testCollection.update({
      where: { id },
      data: { order: data.order, isActive: data.isActive },
    });
  }

  async replaceItems(collectionId: string, testIds: string[]) {
    await this.prisma.testCollectionItem.deleteMany({ where: { collectionId } });
    if (testIds.length) {
      await this.prisma.testCollectionItem.createMany({
        data: testIds.map((testId, i) => ({ collectionId, testId, order: i + 1 })),
      });
    }
  }

  async softDeleteCollection(id: string, deletedAt: Date) {
    await this.prisma.testCollection.update({
      where: { id },
      data: { isDeleted: true, deletedAt },
    });
  }
}
