import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  ADMIN_USERS_REPOSITORY,
  type AdminUsersRepository,
  type UserFilter,
} from "./admin-users.repository";

export interface UpdateUserDto {
  role?: string; // faqat superadmin o'zgartira oladi (controllerda tekshiriladi)
  isPremium?: boolean;
  isBlocked?: boolean;
}

/** Admin user list and user edit. */
@Injectable()
export class AdminUsersService {
  constructor(@Inject(ADMIN_USERS_REPOSITORY) private readonly repo: AdminUsersRepository) {}

  /** Ro'yxat — qidiruv (ism/username/telegramId) + rol filtri + sahifalash. */
  async listUsers(opts: { search?: string; role?: string; page?: number; pageSize?: number }) {
    const page = Math.max(1, opts.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 20));
    const filter: UserFilter = { role: opts.role, search: opts.search };
    const [rows, total] = await Promise.all([
      this.repo.findUsers(filter, (page - 1) * pageSize, pageSize),
      this.repo.countUsers(filter),
    ]);
    return { rows, total, page, pageSize };
  }

  /**
   * Foydalanuvchini tahrirlash — `role` MAYDONI faqat `allowRoleChange=true`
   * (chaqiruvchi superadmin) bo'lsa qabul qilinadi — imtiyoz eskalatsiyasidan himoya.
   */
  async updateUser(id: string, dto: UpdateUserDto, allowRoleChange: boolean) {
    const user = await this.repo.findUser(id);
    if (!user) throw new NotFoundException("Foydalanuvchi topilmadi");
    if (dto.role && !allowRoleChange) {
      throw new ForbiddenException("Faqat superadmin rolni o'zgartira oladi");
    }
    return this.repo.updateUser(id, {
      role: allowRoleChange ? (dto.role ?? undefined) : undefined,
      isPremium: dto.isPremium ?? undefined,
      isBlocked: dto.isBlocked ?? undefined,
    });
  }
}
