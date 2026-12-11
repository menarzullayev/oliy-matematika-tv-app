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

async function bootstrap() {
  // DEF-013: production'da xavfli/yetishmayotgan sozlama bilan ishga tushmaymiz (qiymatlar chiqarilmaydi).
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
  app.useGlobalFilters(new AllExceptionsFilter());
  const port = Number(process.env.PORT ?? 8010);
  await app.listen(port, "0.0.0.0");
  // [№14] Re-engagement soatlik tsikli (REENGAGE_ENABLED=1 bo'lganda)
  app.get(ReengageLoop).start();
  logger.info("api_started", { port });
}
void bootstrap();
