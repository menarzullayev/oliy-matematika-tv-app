import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { createHmac } from "crypto";
import type { AuthResponse, Lang, Role, UserDto } from "@malakapro/shared";
import { hashMatches } from "../domain/initdata";
import {
  cleanStartParam,
  extrasFields,
  profileFields,
  type TgUserLike,
} from "../../shared/domain/telegram-profile";
import { evaluateRefresh, refreshExpiry } from "../domain/refresh-rotation";
import { AUTH_REPOSITORY, type AuthRepository } from "./auth.repository";
import { AUTH_TOKENS, type AuthTokens } from "./auth.tokens.port";

@Injectable()
export class AuthService {
  constructor(
    @Inject(AUTH_REPOSITORY) private readonly repo: AuthRepository,
    @Inject(AUTH_TOKENS) private readonly tokens: AuthTokens,
  ) {}

  /** Telegram WebApp initData ni HMAC bilan tekshirish */
  private verifyInitData(initData: string): {
    user: TgUserLike & Record<string, string>;
    chatType?: string;
    chatInstance?: string;
    startParam?: string;
  } {
    const token = process.env.BOT_TOKEN;
    if (!token) throw new UnauthorizedException("BOT_TOKEN sozlanmagan");
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) throw new UnauthorizedException("initData: hash yo'q");
    params.delete("hash");
    const dataCheckString = [...params.entries()]
      .map(([k, v]) => `${k}=${v}`)
      .sort()
      .join("\n");
    const secret = createHmac("sha256", "WebAppData").update(token).digest();
    const computed = createHmac("sha256", secret).update(dataCheckString).digest("hex");
    if (!hashMatches(computed, hash)) throw new UnauthorizedException("initData: imzo noto'g'ri");
    const authDate = Number(params.get("auth_date") ?? 0);
    if (!authDate || Math.floor(Date.now() / 1000) - authDate > 86400) {
      throw new UnauthorizedException("initData: eskirgan");
    }
    const userJson = params.get("user");
    if (!userJson) throw new UnauthorizedException("initData: user yo'q");
    return {
      user: JSON.parse(userJson) as TgUserLike & Record<string, string>,
      chatType: params.get("chat_type") ?? undefined,
      chatInstance: params.get("chat_instance") ?? undefined,
      startParam: params.get("start_param") ?? undefined,
    };
  }

  async login(initData: string): Promise<AuthResponse> {
    const verified = this.verifyInitData(initData);
    const tg = verified.user;
    const telegramId = String(tg.id);
    const roots = (process.env.ROOT_TELEGRAM_IDS ?? "").split(",").map((s) => s.trim());
    const isSuper = roots.includes(telegramId);
    const language: Lang = "uz";

    const now = new Date();
    const param = cleanStartParam(verified.startParam);
    const common = { ...profileFields(tg), ...extrasFields(verified), lastSeenAt: now };
    const user = await this.repo.upsertUser({
      where: { telegramId },
      create: {
        telegramId,
        ...common,
        language,
        role: isSuper ? "superadmin" : "user",
        ...(param ? { firstStartParam: param, lastStartParam: param } : {}),
      },
      update: {
        ...common,
        ...(param ? { lastStartParam: param } : {}),
        ...(isSuper ? { role: "superadmin" } : {}),
      },
    });
    if (user.isBlocked) throw new UnauthorizedException("Hisob bloklangan");
    return this.issue(user);
  }

  /**
   * Refresh token rotatsiyasi [MP-088, ADR-0030]. Taqdim etilgan tokenning
   * `jti` (RefreshToken qatori) holatini tekshiradi; qabul qilinsa eskisini
   * bekor qiladi va YANGI token beradi. Bekor qilingan/mavjud bo'lmagan token
   * qayta ishlatishga urinilsa RAD etiladi (reuse detection).
   */
  async refresh(refreshToken: string): Promise<AuthResponse> {
    let decoded: { sub: string; typ?: string; jti?: string };
    try {
      decoded = this.tokens.verify<{ sub: string; typ?: string; jti?: string }>(refreshToken);
    } catch {
      throw new UnauthorizedException("refresh: noto'g'ri");
    }
    if (decoded.typ !== "refresh") throw new UnauthorizedException("refresh: tur noto'g'ri");
    if (!decoded.jti) throw new UnauthorizedException("refresh: jti yo'q");

    const stored = await this.repo.findRefresh(decoded.jti);
    const decision = evaluateRefresh(
      stored ? { revokedAt: stored.revokedAt, expiresAt: stored.expiresAt } : null,
    );
    if (!decision.ok) {
      throw new UnauthorizedException(`refresh: rad etildi (${decision.reason})`);
    }

    const user = await this.repo.findUser(decoded.sub);
    if (!user) throw new UnauthorizedException("refresh: user topilmadi");
    if (user.isBlocked) throw new UnauthorizedException("Hisob bloklangan");

    // Eski tokenni bekor qilamiz (rotatsiya) — endi qayta ishlatilmaydi.
    await this.repo.revokeRefresh(stored!.id);

    return this.issue(user);
  }

  async profile(userId: string): Promise<UserDto> {
    const user = await this.repo.findUser(userId);
    if (!user) throw new UnauthorizedException();
    return this.toDto(user);
  }

  private toDto(user: {
    id: string;
    telegramId: string;
    fullName: string;
    language: string;
    isPremium: boolean;
    role: string;
  }): UserDto {
    return {
      id: user.id,
      telegramId: user.telegramId,
      fullName: user.fullName,
      language: user.language as Lang,
      isPremium: user.isPremium,
      role: user.role as Role,
    };
  }

  private async issue(user: {
    id: string;
    telegramId: string;
    fullName: string;
    language: string;
    isPremium: boolean;
    role: string;
  }): Promise<AuthResponse> {
    const accessToken = this.tokens.sign(
      { sub: user.id, tid: user.telegramId, role: user.role },
      { expiresIn: Number(process.env.JWT_ACCESS_TTL ?? 3600) },
    );

    // Refresh rotatsiyasi [MP-088]: har token bir DB qatori (jti) bilan bog'lanadi.
    const ttl = Number(process.env.JWT_REFRESH_TTL ?? 2592000);
    const row = await this.repo.createRefresh(user.id, refreshExpiry(ttl));
    const refreshToken = this.tokens.sign(
      { sub: user.id, typ: "refresh", jti: row.id },
      { expiresIn: ttl },
    );
    return { user: this.toDto(user), accessToken, refreshToken };
  }
}
