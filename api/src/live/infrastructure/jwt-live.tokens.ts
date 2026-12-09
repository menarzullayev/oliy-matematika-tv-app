import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { LiveTokens } from "../application/live.repository";

/** Socket access token check of the live gateway (the same JWT secret as the HTTP guard). */
@Injectable()
export class JwtLiveTokens implements LiveTokens {
  constructor(private readonly jwt: JwtService) {}

  verify(token: string): { sub: string; role?: string } {
    return this.jwt.verify<{ sub: string; role?: string }>(token);
  }
}
