import { config } from "dotenv";
import { resolve } from "path";
// Monorepo ildizidagi .env (api/dist yoki api/src -> ../../.env)
config({ path: resolve(__dirname, "../../.env") });

import "reflect-metadata";
import helmet from "helmet";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { ResponseInterceptor } from "./common/response.interceptor";
import { ReengageLoop } from "./user/presentation/reengage-loop";
import { AllExceptionsFilter } from "./common/exception.filter";
import { logger } from "./common/logger";
import { checkProductionEnv } from "./common/env-guard";
import { requestId } from "./common/request-id";
import { PrismaService } from "./prisma/prisma.service";
import { startOpsServer } from "./shared/infrastructure/ops/ops-server";
import { startHealthchecks } from "./shared/infrastructure/healthchecks/healthchecks";
import { isApiReady } from "./shared/infrastructure/readiness";
import { captureError, initSentry } from "./sentry";

async function bootstrap() {
  // DEF-013: production'da xavfli/yetishmayotgan sozlama bilan ishga tushmaymiz (qiymatlar chiqarilmaydi).
  // 0008.11e: Sentry only when SENTRY_DSN is set; before the app starts so startup errors are captured too.
  const sentryOn = initSentry();
  const envCheck = checkProductionEnv(process.env);
  for (const w of envCheck.warnings) logger.warn("env_warning", { message: w });
  if (envCheck.errors.length > 0) {
    for (const e of envCheck.errors) logger.error("env_invalid", { message: e });
    process.exit(1);
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Xavfsizlik header'lari [ADR-0030]. Mini App resurslari uchun cross-origin
  // resource policy'ni yumshatamiz (Telegram WebView pdf/audio/video stream).
  app.use(requestId);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: false, // webapp alohida origin; CSP Cloudflare/webapp tarafida.
    }),
  );
  // Material yuklash (base64 JSON body) uchun limitni oshiramiz [M5].
  const bodyLimit = process.env.BODY_LIMIT ?? "16mb";
  app.useBodyParser("json", { limit: bodyLimit });
  app.useBodyParser("urlencoded", { limit: bodyLimit, extended: true });
  const origins = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins.length ? origins : true, credentials: true });
  app.setGlobalPrefix("api/v1", { exclude: ["health"] });
  app.useGlobalInterceptors(new ResponseInterceptor());
  // Global xato filtri [ADR-0024]: log + 500'da Telegram alert.
  // 5xx errors reach Sentry only when it started; 4xx are never reported.
  app.useGlobalFilters(new AllExceptionsFilter(sentryOn ? captureError : undefined));
  const port = Number(process.env.PORT ?? 8010);
  let listening = false;
  await app.listen(port, "0.0.0.0");
  listening = true;
  // 0008.22: /ready and /metrics on 127.0.0.1 and their own port (OPS_PORT, optional); the Healthchecks
  // heartbeat (HC_PING_KEY, optional) uses the same readiness.
  const ready = () => isApiReady(app.get(PrismaService), () => listening);
  const opsPort = process.env.OPS_PORT;
  if (opsPort) {
    // A busy port must not stop the API: it runs on without probes (rule 15).
    try {
      await startOpsServer({
        port: Number(opsPort),
        ready,
        version: process.env.npm_package_version ?? "dev",
      });
    } catch (e) {
      logger.error("ops_port_unavailable", {
        port: Number(opsPort),
        code: (e as { code?: string }).code ?? "unknown",
      });
    }
  }
  startHealthchecks({ key: process.env.HC_PING_KEY, slug: "oliy-api", ready });
  // [№14] Re-engagement soatlik tsikli (REENGAGE_ENABLED=1 bo'lganda)
  app.get(ReengageLoop).start();
  logger.info("api_started", { port });
}
void bootstrap();
