/** Auth persistence port (Y1-2, 0008.123). Implemented by PrismaAuthRepository; bound in auth.module.ts. */
export const AUTH_REPOSITORY = Symbol("AUTH_REPOSITORY");

export interface UserRow {
  id: string;
  telegramId: string;
  fullName: string;
  language: string;
  isPremium: boolean;
  role: string;
  isBlocked: boolean;
}

export interface RefreshRow {
  id: string;
  revokedAt: Date | null;
  expiresAt: Date;
}

export interface AuthRepository {
  /** Creates or updates the user by Telegram id; the write data is built by the service. */
  upsertUser(args: {
    where: { telegramId: string };
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }): Promise<UserRow>;
  findUser(id: string): Promise<UserRow | null>;
  findRefresh(id: string): Promise<RefreshRow | null>;
  /** Marks a refresh token revoked now (rotation). */
  revokeRefresh(id: string): Promise<void>;
  createRefresh(userId: string, expiresAt: Date): Promise<{ id: string }>;
}
