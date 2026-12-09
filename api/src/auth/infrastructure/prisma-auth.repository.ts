import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthRepository, RefreshRow, UserRow } from "../application/auth.repository";

/** Prisma adapter of the auth port. Same queries, same data, as the service issued before the split. */
@Injectable()
export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  upsertUser(args: {
    where: { telegramId: string };
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }): Promise<UserRow> {
    return this.prisma.user.upsert({
      where: args.where,
      create: args.create as Prisma.UserCreateInput,
      update: args.update as Prisma.UserUpdateInput,
    });
  }

  findUser(id: string): Promise<UserRow | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  findRefresh(id: string): Promise<RefreshRow | null> {
    return this.prisma.refreshToken.findUnique({ where: { id } });
  }

  async revokeRefresh(id: string): Promise<void> {
    await this.prisma.refreshToken.update({ where: { id }, data: { revokedAt: new Date() } });
  }

  createRefresh(userId: string, expiresAt: Date): Promise<{ id: string }> {
    return this.prisma.refreshToken.create({ data: { userId, expiresAt } });
  }
}
