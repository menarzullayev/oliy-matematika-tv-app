import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Patch,
  UseGuards,
} from "@nestjs/common";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { PrismaService } from "../prisma/prisma.service";
import type { SetupStore } from "./application/setup-store";
import { PrismaSetupStore } from "./infrastructure/setup-store";
import { logger } from "../common/logger";
import { JwtGuard } from "../auth/presentation/jwt.guard";
import { RolesGuard } from "../auth/presentation/roles.guard";
import { Roles } from "../auth/presentation/roles.decorator";
import {
  isProvider,
  normalizeProvider,
  PROVIDER_KEY,
  PROVIDERS,
  type AiProvider,
} from "./infrastructure/provider";
import { parseEnvFile } from "./ai-solve.service";

/** Which provider credentials exist in the server-side env file (names only, never values). */
export function providerKeysPresent(): Record<AiProvider, boolean> {
  const envFile =
    process.env.AI_ENV_FILE || join(homedir(), ".config", "oliymat-ai", "claude-token.env");
  const secrets = existsSync(envFile) ? parseEnvFile(readFileSync(envFile, "utf8")) : {};
  return { subscription: !!secrets[PROVIDER_KEY.subscription], api: !!secrets[PROVIDER_KEY.api] };
}

/** AI provider switch: read and change `ai_config.provider` (the worker reads it on every call: no deploy needed). */
@Injectable()
export class AiConfigService {
  private readonly store: SetupStore;

  constructor(private readonly prisma: PrismaService) {
    this.store = new PrismaSetupStore(prisma);
  }

  async get() {
    const cfg = await this.store.upsertConfig({}, {});
    return {
      provider: normalizeProvider(cfg.provider),
      providers: PROVIDERS,
      keysPresent: providerKeysPresent(),
    };
  }

  /** Explicit admin choice. Invalid value -> 400; chosen provider has no key on the server -> 409 (nothing changes). */
  async setProvider(value: unknown, actor?: string) {
    if (!isProvider(value))
      throw new BadRequestException(`provider must be one of: ${PROVIDERS.join(", ")}`);
    if (!providerKeysPresent()[value]) throw new ConflictException(`provider_key_missing:${value}`);
    await this.store.upsertConfig({ provider: value }, { provider: value });
    logger.info("ai_provider_changed", { provider: value, by: actor ?? "unknown" });
    return this.get();
  }
}

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin/ai")
export class AiConfigController {
  constructor(private readonly cfg: AiConfigService) {}

  @Get("provider")
  get() {
    return this.cfg.get();
  }

  @Patch("provider")
  set(@Body() b: { provider?: unknown }) {
    return this.cfg.setProvider(b?.provider);
  }
}
