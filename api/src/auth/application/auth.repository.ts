/** Auth persistence port (Y1-2, 0008.123). Implemented by PrismaAuthRepository; bound in auth.module.ts. */
import type { extrasFields, profileFields } from "../../shared/domain/telegram-profile";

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

/** Fields the service writes on every login: the Telegram profile, the extras and the last-seen time. */
export interface UserCommonWrite
  extends ReturnType<typeof profileFields>, ReturnType<typeof extrasFields> {
  lastSeenAt: Date;
}

/** First login: the new user row, with its role and the start parameter when one was sent. */
export interface UserCreateWrite extends UserCommonWrite {
  telegramId: string;
  language: string;
  role: string;
  firstStartParam?: string;
  lastStartParam?: string;
}

/** Later logins: the profile, the start parameter when one was sent, and the superadmin role for root ids. */
export interface UserUpdateWrite extends UserCommonWrite {
  lastStartParam?: string;
  role?: string;
}

export interface AuthRepository {
  /** Creates or updates the user by Telegram id. */
  upsertUser(args: {
    where: { telegramId: string };
    create: UserCreateWrite;
    update: UserUpdateWrite;
  }): Promise<UserRow>;
  findUser(id: string): Promise<UserRow | null>;
  findRefresh(id: string): Promise<RefreshRow | null>;
  /** Marks a refresh token revoked now (rotation). */
  revokeRefresh(id: string): Promise<void>;
  createRefresh(userId: string, expiresAt: Date): Promise<{ id: string }>;
}
