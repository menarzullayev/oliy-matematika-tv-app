/**
 * Production muhit tekshiruvi (DEF-013). NODE_ENV=production da xavfli/yetishmayotgan sozlama bilan
 * ishga tushishni RAD etadi (aks holda JWT_SECRET qattiq yozilgan "dev-insecure-secret-change-me"
 * ga tushib, istalgan kishi admin JWT yasay oladi). Qiymatlar HECH QACHON xabarga chiqmaydi.
 */
export interface EnvCheck {
  errors: string[];
  warnings: string[];
}

export const INSECURE_JWT_FALLBACK = "dev-insecure-secret-change-me";

export function checkProductionEnv(env: Record<string, string | undefined>): EnvCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (env.NODE_ENV !== "production") return { errors, warnings };

  const jwt = env.JWT_SECRET ?? "";
  if (!jwt) errors.push("JWT_SECRET o'rnatilmagan (qattiq yozilgan zaxira qiymatga tushardi)");
  else if (jwt === INSECURE_JWT_FALLBACK) errors.push("JWT_SECRET zaxira (dev) qiymatga teng");
  else if (jwt.length < 32) errors.push("JWT_SECRET juda qisqa (kamida 32 belgi)");

  const bot = env.BOT_TOKEN ?? "";
  if (!bot) errors.push("BOT_TOKEN o'rnatilmagan");
  else if (!/^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(bot))
    errors.push("BOT_TOKEN formati noto'g'ri (raqam:belgilar)");

  const web = env.WEBAPP_URL ?? "";
  if (!/^https:\/\/[^\s/]+/.test(web))
    errors.push("WEBAPP_URL https:// bilan boshlanishi shart (Telegram Mini App)");

  const roots = (env.ROOT_TELEGRAM_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (roots.length === 0) errors.push("ROOT_TELEGRAM_IDS bo'sh (admin yo'q)");
  else if (!roots.every((r) => /^\d{5,}$/.test(r)))
    errors.push("ROOT_TELEGRAM_IDS faqat raqamli ID'lar (vergul bilan)");

  if (!env.DATABASE_URL) errors.push("DATABASE_URL o'rnatilmagan");

  const mode = env.BOT_MODE || "polling";
  if (mode !== "polling" && mode !== "webhook")
    errors.push("BOT_MODE polling yoki webhook bo'lishi kerak");
  if (mode === "webhook") {
    if ((env.WEBHOOK_SECRET ?? "").length < 24)
      errors.push("webhook rejimida WEBHOOK_SECRET kamida 24 belgi");
    if (!(env.PUBLIC_URL ?? "").startsWith("https://"))
      errors.push("webhook rejimida PUBLIC_URL (https) kerak");
  }

  if (!env.CORS_ORIGINS)
    warnings.push("CORS_ORIGINS bo'sh: istalgan origin'ga ruxsat (WEBAPP_URL ni qo'ying)");
  if (env.THROTTLE_LIMIT || env.PAYMENT_THROTTLE_LIMIT)
    warnings.push("THROTTLE_* test uchun; production'da standart qiymatlar kerak");
  if (env.SOLVER_PROVIDER === "mock")
    errors.push("SOLVER_PROVIDER=mock production'da taqiqlangan (soxta yechim)");

  return { errors, warnings };
}
