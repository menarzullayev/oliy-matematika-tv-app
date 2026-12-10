import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  AdminUsersRepository,
  UserFilter,
  UserFlagsUpdate,
  UserListRow,
} from "../application/admin-users.repository";

@Injectable()
export class PrismaAdminUsersRepository implements AdminUsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findUsers(filter: UserFilter, skip: number, take: number): Promise<UserListRow[]> {
    return this.prisma.user.findMany({
      where: where(filter),
      orderBy: { createdAt: "desc" },
      skip,
      take,
      select: {
        id: true,
        telegramId: true,
        fullName: true,
        username: true,
        role: true,
        isPremium: true,
        isBlocked: true,
        createdAt: true,
      },
    });
  }

  countUsers(filter: UserFilter) {
    return this.prisma.user.count({ where: where(filter) });
  }

  findUser(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  updateUser(id: string, data: UserFlagsUpdate) {
    return this.prisma.user.update({
      where: { id },
      data: { role: data.role, isPremium: data.isPremium, isBlocked: data.isBlocked },
      select: { id: true, role: true, isPremium: true, isBlocked: true },
    });
  }
}

/** The same filter as before: role when given; search across name, username and telegram id. */
function where(filter: UserFilter) {
  return {
    ...(filter.role ? { role: filter.role } : {}),
    ...(filter.search
      ? {
          OR: [
            { fullName: { contains: filter.search } },
            { username: { contains: filter.search } },
            { telegramId: { contains: filter.search } },
          ],
        }
      : {}),
  };
}
