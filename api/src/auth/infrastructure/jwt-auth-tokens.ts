import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { AuthTokens } from "../application/auth.tokens.port";

@Injectable()
export class JwtAuthTokens implements AuthTokens {
  constructor(private readonly jwt: JwtService) {}

  sign(payload: Record<string, unknown>, options: { expiresIn: number }): string {
    return this.jwt.sign(payload, options);
  }

  verify<T extends object>(token: string): T {
    return this.jwt.verify<T>(token);
  }
}
