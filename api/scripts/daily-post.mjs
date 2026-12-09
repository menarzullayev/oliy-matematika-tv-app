#!/usr/bin/env node
/**
 * "Kun masalasi" manual trigger for the owner [workstream K].
 *   node scripts/daily-post.mjs --dry-run [--date YYYY-MM-DD]          generate and PRINT the texts only (no Telegram, no daily_posts row; the cost is booked)
 *   node scripts/daily-post.mjs [--date YYYY-MM-DD] [--force]          run the due step for the date (generate -> post), time windows ignored with --force
 *   node scripts/daily-post.mjs --date YYYY-MM-DD --reveal             post the solution now (only a `posted` row is revealed)
 * Needs a built api (`pnpm --filter @malakapro/api build`), DATABASE_URL, BOT_TOKEN and DAILY_CHANNEL_ID in the environment (never printed).
 * --force never re-sends a problem or a solution that is already `posted`/`revealed`: edit that daily_posts row by hand if you really must.
 */
import { pathToFileURL, fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const USAGE =
  "foydalanish: node scripts/daily-post.mjs [--dry-run] [--date YYYY-MM-DD] [--force] [--reveal]";

const validDate = (s) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

export function parseArgs(argv) {
  const o = { dryRun: false, force: false, reveal: false, date: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") o.dryRun = true;
    else if (a === "--force") o.force = true;
    else if (a === "--reveal") o.reveal = true;
    else if (a === "--date") {
      o.date = argv[++i] ?? "";
      if (!validDate(o.date))
        throw new Error(`yaroqsiz sana: ${String(o.date).slice(0, 20)} (YYYY-MM-DD)`);
    } else throw new Error(`noma'lum argument: ${String(a).slice(0, 30)}\n${USAGE}`);
  }
  if (o.dryRun && (o.force || o.reveal))
    throw new Error("--dry-run bilan --force/--reveal birga ishlamaydi");
  return o;
}

const OUTCOME_TEXT = {
  off: "O'chiq: DAILY_CHANNEL_ID o'rnatilmagan.",
  none: "Hozir bajariladigan qadam yo'q (vaqt oynasi yoki holat). Qo'lda: --force.",
  generated:
    "Masala tayyorlandi (status ready). Kanalga chiqarish: yana ishga tushiring (--force) yoki 08:00 ni kuting.",
  generate_failed: "Masala tayyorlanmadi (tasdiqlanmadi yoki xato); adminlarga xabar ketdi.",
  posted: "Masala kanalga yuborildi.",
  revealed: "Yechim kanalga yuborildi.",
  skipped: "Masala o'tkazib yuborildi (19:00 dan keyin).",
  recovered: "Osilib qolgan qadam yopildi (uncertain/failed); kanalni tekshiring.",
  blocked_disabled: "AI xizmati o'chiq (ai_config.enabled).",
  blocked_budget: "Oylik AI byudjeti tugagan.",
  send_failed: "Telegram yubormadi; 15 daqiqadan keyin qayta uriniladi.",
  uncertain: "Yuborilganmi-yo'qmi noma'lum: kanalni tekshiring.",
  exists: "Bu sana uchun qator allaqachon bor.",
};

/** `svc` = AiDailyService. Returns the text to print (pure, for tests). */
export async function run(argv, svc, tashkentDate) {
  const o = parseArgs(argv);
  const date = o.date ?? tashkentDate(new Date());
  if (o.dryRun) {
    const r = await svc.dryRun(date);
    if (!r.ok && !r.result)
      return `Dry-run rad etildi: ${r.reason === "budget" ? OUTCOME_TEXT.blocked_budget : OUTCOME_TEXT.blocked_disabled}`;
    const res = r.result;
    if (!r.ok)
      return `Dry-run: masala chiqmadi (${res.status}: ${String(res.error ?? res.reason ?? "").slice(0, 200)}), xarajat $${Number(res.cost_usd ?? 0).toFixed(4)}`;
    return [
      `=== ${date} · ${res.topic_label ?? res.topic} · $${Number(res.cost_usd ?? 0).toFixed(4)} (kanalga yuborilmadi) ===`,
      "",
      "--- 08:00 POST ---",
      res.post_text,
      "",
      "--- 20:00 YECHIM ---",
      res.solution,
    ].join("\n");
  }
  const out = await svc.runOnce(date, { force: o.force, forceReveal: o.reveal });
  return `${date}: ${out}. ${OUTCOME_TEXT[out] ?? ""}`.trim();
}

async function main() {
  const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "ai");
  const load = (f) => import(pathToFileURL(join(dist, f)).href);
  const { PrismaClient } = await import("@prisma/client");
  const { prismaOptions } = await import("../prisma/client-options.cjs");
  const { AiQueueService } = await load("ai-queue.service.js");
  const { AiSolveService } = await load("ai-solve.service.js");
  const { AiDailyService } = await load("ai-daily.service.js");
  const { tashkentDate } = await load("ai-daily.js");
  const prisma = new PrismaClient(prismaOptions());
  try {
    const queue = new AiQueueService(prisma);
    const svc = new AiDailyService(prisma, queue, new AiSolveService(prisma, queue)); // timers are not started (no onModuleInit)
    console.log(await run(process.argv.slice(2), svc, tashkentDate));
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(String(e?.message ?? e).slice(0, 300));
    process.exit(1);
  });
}
