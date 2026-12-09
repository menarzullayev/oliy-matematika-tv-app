import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  MaterialFileCreateInput,
  MaterialModuleCreateInput,
  MaterialModuleTranslationCreateInput,
  MaterialModuleTranslationUpdateInput,
  MaterialModuleUpdateInput,
  MaterialTopicCreateInput,
  MaterialsRepository,
} from "../application/materials.repository";

/** Prisma adapter of the materials port. Same where, include, select and order as the service had. */
@Injectable()
export class PrismaMaterialsRepository implements MaterialsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findUser(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId } });
  }

  findUserTelegramId(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId }, select: { telegramId: true } });
  }

  listActiveModules() {
    return this.prisma.materialModule.findMany({
      where: { isDeleted: false, isActive: true },
      include: {
        translations: true,
        topics: {
          where: { isDeleted: false, isActive: true },
          select: { _count: { select: { files: { where: { isDeleted: false } } } } },
        },
      },
      orderBy: { order: "asc" },
    });
  }

  findModuleForUser(id: string, seeInactive: boolean) {
    return this.prisma.materialModule.findFirst({
      where: { id, isDeleted: false, ...(seeInactive ? {} : { isActive: true }) },
      include: {
        translations: true,
        topics: {
          where: { isDeleted: false, isActive: true },
          orderBy: { order: "asc" },
          include: {
            translations: true,
            _count: { select: { files: { where: { isDeleted: false } } } },
          },
        },
      },
    });
  }

  findTopicForUser(id: string, seeInactive: boolean) {
    return this.prisma.materialTopic.findFirst({
      where: {
        id,
        isDeleted: false,
        ...(seeInactive ? {} : { isActive: true, module: { isDeleted: false, isActive: true } }),
      },
      include: {
        translations: true,
        module: true,
        files: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
  }

  findFileForUser(id: string, seeInactive: boolean) {
    return this.prisma.materialFile.findFirst({
      where: {
        id,
        isDeleted: false,
        ...(seeInactive
          ? {}
          : {
              topic: {
                isDeleted: false,
                isActive: true,
                module: { isDeleted: false, isActive: true },
              },
            }),
      },
      include: {
        translations: true,
        topic: { include: { module: true } },
      },
    });
  }

  listModulesAdmin() {
    return this.prisma.materialModule.findMany({
      where: { isDeleted: false },
      include: { translations: true, _count: { select: { topics: true } } },
      orderBy: { order: "asc" },
    });
  }

  createModule(data: MaterialModuleCreateInput) {
    return this.prisma.materialModule.create({
      data,
      include: { _count: { select: { topics: true } } },
    });
  }

  findModule(id: string) {
    return this.prisma.materialModule.findUnique({ where: { id } });
  }

  findModuleNotDeleted(id: string) {
    return this.prisma.materialModule.findFirst({ where: { id, isDeleted: false } });
  }

  updateModule(id: string, data: MaterialModuleUpdateInput) {
    return this.prisma.materialModule.update({ where: { id }, data });
  }

  upsertModuleTranslation(
    moduleId: string,
    lang: string,
    create: MaterialModuleTranslationCreateInput,
    update: MaterialModuleTranslationUpdateInput,
  ) {
    return this.prisma.materialModuleTranslation.upsert({
      where: { moduleId_lang: { moduleId, lang } },
      create,
      update,
    });
  }

  async softDeleteModuleCascade(id: string, now: Date) {
    // [B3/O1] Kaskad: modul o'chsa mavzu+fayllar ham soft-delete bo'ladi va
    // fayllarning fizik baytlari storage'dan olib tashlanadi (orfan qolmasin).
    const files = await this.prisma.materialFile.findMany({
      where: { topic: { moduleId: id }, isDeleted: false },
      select: { id: true, storageKey: true },
    });
    await this.prisma.$transaction([
      this.prisma.materialFile.updateMany({
        where: { topic: { moduleId: id }, isDeleted: false },
        data: { isDeleted: true, deletedAt: now },
      }),
      this.prisma.materialTopic.updateMany({
        where: { moduleId: id, isDeleted: false },
        data: { isDeleted: true, deletedAt: now },
      }),
      this.prisma.materialModule.update({
        where: { id },
        data: { isDeleted: true, deletedAt: now },
      }),
    ]);
    return files;
  }

  createTopic(data: MaterialTopicCreateInput) {
    return this.prisma.materialTopic.create({ data });
  }

  findTopic(id: string) {
    return this.prisma.materialTopic.findUnique({ where: { id } });
  }

  findTopicNotDeleted(id: string) {
    return this.prisma.materialTopic.findFirst({ where: { id, isDeleted: false } });
  }

  async softDeleteTopicCascade(id: string, now: Date) {
    // [B3/O1] Kaskad: mavzu o'chsa fayllari ham soft-delete + storage tozalash.
    const files = await this.prisma.materialFile.findMany({
      where: { topicId: id, isDeleted: false },
      select: { id: true, storageKey: true },
    });
    await this.prisma.$transaction([
      this.prisma.materialFile.updateMany({
        where: { topicId: id, isDeleted: false },
        data: { isDeleted: true, deletedAt: now },
      }),
      this.prisma.materialTopic.update({
        where: { id },
        data: { isDeleted: true, deletedAt: now },
      }),
    ]);
    return files;
  }

  countActiveFiles(topicId: string) {
    return this.prisma.materialFile.count({ where: { topicId, isDeleted: false } });
  }

  createFile(data: MaterialFileCreateInput) {
    return this.prisma.materialFile.create({ data });
  }

  findFile(id: string) {
    return this.prisma.materialFile.findUnique({ where: { id } });
  }

  async softDeleteFile(id: string, now: Date) {
    await this.prisma.materialFile.update({
      where: { id },
      data: { isDeleted: true, deletedAt: now },
    });
  }
}
