import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { AuthedRequest } from "../../common/http";

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const auth: string | undefined = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) {
      throw new UnauthorizedException("Token yo'q");
    }
    try {
      req.user = this.jwt.verify(auth.slice(7));
    } catch {
      throw new UnauthorizedException("Token noto'g'ri yoki eskirgan");
    }
    return true;
  }
}
