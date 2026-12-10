/** Port of the admin user list and user edit (one method per query of the old code). */

export const ADMIN_USERS_REPOSITORY = Symbol("ADMIN_USERS_REPOSITORY");

export interface UserFilter {
  role?: string;
  search?: string;
}

export interface UserListRow {
  id: string;
  telegramId: string;
  fullName: string;
  username: string | null;
  role: string;
  isPremium: boolean;
  isBlocked: boolean;
  createdAt: Date;
}

export interface UserFlagsUpdate {
  role?: string;
  isPremium?: boolean;
  isBlocked?: boolean;
}

export interface AdminUsersRepository {
  findUsers(filter: UserFilter, skip: number, take: number): Promise<UserListRow[]>;
  countUsers(filter: UserFilter): Promise<number>;
  findUser(id: string): Promise<{ id: string } | null>;
  updateUser(
    id: string,
    data: UserFlagsUpdate,
  ): Promise<{ id: string; role: string; isPremium: boolean; isBlocked: boolean }>;
}
