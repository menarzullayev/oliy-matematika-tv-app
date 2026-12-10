import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { AuthedRequest } from "../../common/http";
import { isRefreshPayload } from "../../shared/domain/tokens";

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const auth: string | undefined = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) {
      throw new UnauthorizedException("Token yo'q");
    }
    let payload: object;
    try {
      payload = this.jwt.verify(auth.slice(7));
    } catch {
      throw new UnauthorizedException("Token noto'g'ri yoki eskirgan");
    }
    // A refresh token is not an access token (it is valid only at /auth/refresh).
    if (isRefreshPayload(payload)) throw new UnauthorizedException("Token noto'g'ri yoki eskirgan");
    req.user = payload;
    return true;
  }
}
