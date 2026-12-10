import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { verifyToken } from "../../shared/domain/signing";
import { isRefreshPayload } from "../../shared/domain/tokens";
import type { AuthedRequest } from "../../common/http";
import { jwtSecret } from "../../common/jwt-secret";

/**
 * Fayl yuklab olish route'i uchun guard [K1 fix].
 *
 * Muammo edi: `files/:id/download` faqat `JwtGuard` ostida edi, u `Bearer`
 * header talab qiladi. Lekin brauzer iframe/<video>/<audio>/<a> navigatsiyasi
 * Authorization header qo'sha OLMAYDI — signed URL (`?token=&u=`) mavjud bo'lsa-da
 * har fayl ochilishi 401 olardi va butun imzo mexanizmi o'lik kod edi.
 *
 * Bu guard IKKI yo'lni qabul qiladi (biri yetarli):
 *   1) `Authorization: Bearer <jwt>` — JSON signed-URL so'rovi (fetch, Mini App).
 *   2) `?token=<hmac>&u=<userId>` — brauzer media navigatsiyasi (header-siz).
 * Ikkalasida ham `req.user = { sub }` to'ldiriladi; kirish (tier/demo) servis
 * qatlamida qayta tekshiriladi (defense-in-depth).
 */
/** A query parameter as a string. Arrays (`?u=a&u=b`) and missing values are undefined (401 downstream). */
export function queryString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

@Injectable()
export class FileAccessGuard implements CanActivate {
  private readonly secret = jwtSecret();

  constructor(private readonly jwt: JwtService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();

    // 1) Bearer JWT (fetch / Mini App).
    const auth: string | undefined = req.headers.authorization;
    if (auth?.startsWith("Bearer ")) {
      let payload: object;
      try {
        payload = this.jwt.verify(auth.slice(7));
      } catch {
        throw new UnauthorizedException("Token noto'g'ri yoki eskirgan");
      }
      // A refresh token is not an access token (it is valid only at /auth/refresh).
      if (isRefreshPayload(payload))
        throw new UnauthorizedException("Token noto'g'ri yoki eskirgan");
      req.user = payload;
      return true;
    }

    // 2) Signed token + userId (header-siz brauzer navigatsiyasi).
    const fileId: string = req.params?.id ?? "";
    const token = queryString(req.query?.token);
    const userId = queryString(req.query?.u);
    if (token && userId && verifyToken(fileId, userId, token, this.secret)) {
      req.user = { sub: userId };
      return true;
    }

    throw new UnauthorizedException("Token yo'q yoki yaroqsiz");
  }
}
