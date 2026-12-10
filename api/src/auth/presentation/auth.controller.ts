import { Body, Controller, Get, Post, Req, UseGuards } from "@nestjs/common";
import { Throttle, seconds } from "@nestjs/throttler";
import { AuthService } from "../application/auth.service";
import { parseLoginRequest, parseRefreshRequest } from "../application/auth.requests";
import { JwtGuard } from "./jwt.guard";

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // Qattiqroq auth rate-limit [ADR-0030]: 10 urinish/daqiqa (brute-force/replay anti-abuse).
  @Throttle({ default: { limit: 10, ttl: seconds(60) } })
  @Post("auth/login")
  login(@Body() body: unknown) {
    const { initData } = parseLoginRequest(body);
    return this.auth.login(initData);
  }

  @Throttle({ default: { limit: 20, ttl: seconds(60) } })
  @Post("auth/refresh")
  refresh(@Body() body: unknown) {
    const { refreshToken } = parseRefreshRequest(body);
    return this.auth.refresh(refreshToken);
  }

  @UseGuards(JwtGuard)
  @Get("user/profile")
  profile(@Req() req: { user: { sub: string } }) {
    return this.auth.profile(req.user.sub);
  }
}
