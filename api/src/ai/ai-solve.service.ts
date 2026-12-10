import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { SolveRequest } from "@malakapro/bot-core";
import { PrismaService } from "../prisma/prisma.service";
import { logger } from "../common/logger";
import { profileFields } from "../auth/domain/telegram-profile";
import { AiQueueService } from "./ai-queue.service";
import {
  buildProviderEnv,
  maskSecrets,
  normalizeProvider,
  ProviderHealth,
  type AiProvider,
} from "./infrastructure/provider";
import {
  BF_MAX_SOLUTION_CHARS,
  BF_MAX_TRIES_PER_JOB,
  BF_RUNNING_STALE_MS,
  BF_TTL_MS,
  BF_MAX_STATEMENT_CHARS,
  BF_TEXT,
  bfKeyboard,
  decideBatafsil,
  parseBfData,
  type BfMeta,
  type ExpandResult,
} from "./domain/batafsil";
// [workstream A] guard + router + reply language
import {
  AiGuard,
  guardOptionsFromEnv,
  MAX_IMAGE_BYTES as GUARD_MAX_IMAGE_BYTES,
} from "./domain/guard";
import { isReplyLang } from "./domain/lang";
import { langChangedReply } from "./domain/replies";
import { runPreflight } from "./ai-preflight";
import type { ClassifyFn } from "./application/router";
// [/workstream A]
// [workstream E]
import {
  cleanOldDocs,
  docsDirOf,
  isPersonalDose,
  DOSE_REDIRECT,
  makePythonClassifier,
  runCreateJob,
  runExplainJob,
  type CreateResult,
  type ExplainResult,
} from "./application/intent-run";
import { isAdminUser, KIND_OF_INTENT, quotaDenyReply, type QuotaIntent } from "./domain/quota";
// [/workstream E]
import { AiQuizService } from "./ai-quiz.service"; // [workstream G]
import { withPracticeButton } from "./application/quiz"; // [workstream G]
import { AiProService, proPlanOf, type ProTg } from "./ai-pro"; // [workstream P]
// [workstream F2] feedback + referral + share
import {
  applyReaction,
  handleFeedbackCallback,
  replaceFeedbackRows,
  withFeedbackRow,
  type Markup,
  type ReactionInput,
} from "./ai-feedback";
import {
  bonusAvailable,
  consumeBonus,
  maybeGrantReferralOnFirstSolve,
  REFERRAL_TEXT,
} from "./ai-referral";
// [/workstream F2]
// [workstream U] stop button, topics by subject, colored buttons
import type { InlineMarkup, StopRequest } from "@malakapro/bot-core";
import {
  AckTracker,
  draftCanStop,
  draftIdOf,
  guardHost,
  jobContext,
  parseStopData,
  stopJob,
  StopRegistry,
  STOP_PREFIX,
  STOP_TEXT,
  stopKeyboard,
  type JobCtx,
  type StopOutcome,
} from "./ai-stop";
import {
  isThreadGone,
  normalizeSubject,
  pickSubject,
  THREAD_METHODS,
  withThread,
  type TgResult,
} from "./domain/topics";
import { TopicService } from "./application/topics";
import { callWithStyleFallback, quotaDeniedKeyboard } from "./infrastructure/ui";
// [/workstream U]

/** Python quvuri (`ai-worker/aisolver/product.py`) natijasi. */
export interface PipelineResult {
  status: "solved" | "need_clarification" | "cannot_solve" | "solution_is_correct" | "error";
  message?: string;
  question?: string;
  verified?: boolean;
  reasons?: string[];
  final_answer?: string;
  escalated?: boolean;
  models?: { solve?: string; verify?: string };
  style?: string;
  problem_statement?: string;
  provider?: AiProvider;
  cost_usd?: number;
  error?: string;
}

const MAX_IMAGE_BYTES = GUARD_MAX_IMAGE_BYTES; // 10 MB (decision 13/13)
const MAX_TEXT = 4000;
const PIPELINE_TIMEOUT_MS = 10 * 60_000; // bitta ishning umumiy chegarasi (yechish + tekshirish + eskalatsiya)
const IMAGE_WAIT_MS = 2 * 60_000;
const CHOICE_TTL_MS = 15 * 60_000; // ko'p masalali rasmda tanlov muddati
const WARM_IDLE_MS = 50 * 60_000; // Anthropic keshi 1 soat yashaydi: 50 daqiqa bo'sh tursa isitiladi
const WARM_CHECK_MS = 5 * 60_000;
const AVG_JOB_S = 90; // taxminiy bitta ish davomiyligi (navbat vaqtini baholash uchun)
const STAGE_TEXT: Record<string, string> = {
  solve: "📖 Masala o'qilmoqda va yechilmoqda…",
  repair: "✍️ Yechim telefon uchun tartiblanmoqda…",
  verify: "🔎 Yechim mustaqil tekshirilmoqda…",
  expand: "📚 Batafsil yechim yozilmoqda…",
  explain: "💡 Javob tayyorlanmoqda…", // [workstream E]
  create: "📄 Hujjat tayyorlanmoqda…", // [workstream E]
};
const DOCS_TTL_DAYS = Math.max(1, Number(process.env.AI_DOCS_TTL_DAYS ?? 7)); // [workstream E] created documents live this long
const DOCS_CLEAN_EVERY_MS = 60 * 60_000;

const REPLY = {
  accepted: (left: number, ahead = 0, concurrency = 2) => {
    const eta = Math.max(1, Math.ceil(((ahead / concurrency + 1) * AVG_JOB_S) / 60));
    const where =
      ahead > 0
        ? `Navbatda ${ahead + 1}-o'rindasiz, taxminan ${eta}–${eta + 1} daqiqa.`
        : "Yechim taxminan 1–2 daqiqada keladi.";
    return `⏳ Qabul qilindi. ${where}\nBugun yana <b>${left}</b> ta bepul urinish qoldi.`;
  },
  // [workstream E]
  acceptedIntent: (intent: "explain" | "create", left: number) =>
    intent === "explain"
      ? `💡 Qabul qilindi. Javob taxminan 1 daqiqada keladi.\nBugun yana <b>${left}</b> ta bepul tushuntirish qoldi.`
      : `📄 Qabul qilindi. Hujjat taxminan 2–3 daqiqada tayyor bo'ladi.\nBugun yana <b>${left}</b> ta hujjat yaratish qoldi.`,
  disabled: "Bu xizmat hali yoqilmagan. Tez orada ishga tushadi.",
  daily: "Bugungi bepul limit tugadi. Ertaga qayta urinib ko'ring.",
  budget: "Xizmat vaqtincha to'xtatilgan. Keyinroq urinib ko'ring.",
  tooBig: "Rasm juda katta (10 MB dan oshmasin). Kichikroq rasm yuboring.",
  failed: "Kechirasiz, bu safar yechim chiqmadi. Bepul urinishingiz qaytarildi, qayta yuboring.",
};

export interface ScanResult {
  subject?: string; // [workstream U] scan's subject guess (math|physics|...|none)
  status: "scan" | "error";
  problems?: { n: string; title: string }[];
  cost_usd?: number;
  error?: string;
}

/** Kesh isitish qarori (sof): yoqilgan, ishlayotgan ish yo'q va so'nggi faollikdan WARM_IDLE_MS o'tgan. */
export function shouldWarm(i: {
  enabled: boolean;
  running: number;
  now: number;
  lastActivity: number;
}): boolean {
  return i.enabled && i.running === 0 && i.now - i.lastActivity >= WARM_IDLE_MS;
}

export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Tarmoq xatosida (masalan Telegram yopgan keep-alive ulanish) qayta uriniladi; HTTP javobi qaytsa — qaytariladi. */
export async function fetchRetry(
  url: string,
  init: () => RequestInit,
  tries = 3,
): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fetch(url, init());
    } catch (e) {
      last = e;
      const cause = (e as { cause?: { code?: string } }).cause?.code ?? (e as Error).name;
      logger.warn("ai_fetch_retry", { attempt: i + 1, cause: String(cause) });
      if (i < tries - 1) await sleep(300 * (i + 1));
    }
  }
  throw last;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Bot orqali kelgan masalani qabul qiladi (kvota), rasmni saqlaydi, navbatga qo'yadi va worker sikli
 * Python quvurini ishga tushirib, natijani foydalanuvchiga yuboradi. Provayder kaliti/tokeni faqat
 * quvur jarayonining muhitiga beriladi (logga/xabarga tushmaydi).
 */
@Injectable()
export class AiSolveService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private warmTimer: NodeJS.Timeout | null = null;
  lastWarmAt = 0;
  readonly health = new ProviderHealth(); // consecutive provider failures (alert at 3, no automatic switch)
  private bfRunning = 0;
  private running = 0;
  private readonly maxConcurrent = Math.max(1, Number(process.env.AI_MAX_CONCURRENT ?? 2));
  readonly dir = process.env.AI_STORAGE_DIR || resolve(__dirname, "../../storage/ai");
  readonly workerDir = process.env.AI_WORKER_DIR || resolve(__dirname, "../../../ai-worker");
  // [workstream A]
  readonly guard = new AiGuard(guardOptionsFromEnv());
  /** Haiku router seam (python entry aisolver/router.py). null => deterministic heuristic only. */
  classifier: ClassifyFn | null = null;
  // [/workstream A]
  // [workstream G] practice quiz; seams go through `this` so tests can override tgCall/execPython
  private _quiz?: AiQuizService;
  get quiz(): AiQuizService {
    return (this._quiz ??= new AiQuizService(this.prisma, this.queue, () => ({
      dir: this.dir,
      exec: (a, s) => this.execPython(a, s),
      tg: (m, b) => this.tgCall(m, b),
    })));
  }
  // [/workstream G]
  // [workstream P] Pro plan (Telegram Stars); the Telegram seam goes through `this` so tests can override tgCall
  private _pro?: AiProService;
  get pro(): AiProService {
    return (this._pro ??= new AiProService(this.prisma, {
      tg: ((m, b) => this.tgCall(m, b)) as ProTg,
      alert: (t) => this.queue.alertAdmins(t),
    }));
  }
  // [/workstream P]
  /** [workstream F] guest summons: true => a waiting group query answers inline, skip the private delivery. */
  guestHook: ((jobId: string, text: string) => boolean) | null = null;
  // [workstream U]
  readonly stops = new StopRegistry();
  readonly acks = new AckTracker();
  private canStopRejected = false;
  private _topics?: TopicService;
  get topics(): TopicService {
    // no BOT_TOKEN (tests / disabled bot) => no Telegram call at all: topics are simply unavailable
    return (this._topics ??= new TopicService(this.prisma, (m, b) =>
      process.env.BOT_TOKEN
        ? this.tgRaw(m, b)
        : Promise.resolve({ ok: false, description: "no bot token" }),
    ));
  }
  // [/workstream U]

  constructor(
    private readonly prisma: PrismaService,
    readonly queue: AiQueueService, // [workstream E] public: the intent runners use it
  ) {
    // [merge] referral bonus attempts feed the quota (free plan, after the daily limit is used up)
    this.queue.bonus = {
      available: (tx, u, n) => bonusAvailable(tx as never, u, n),
      consume: async (tx, u, n) => (await consumeBonus(tx as never, u, n)) !== null,
    };
  }

  async onModuleInit(): Promise<void> {
    if (process.env.AI_WORKER_ENABLED !== "1") {
      logger.info("ai_worker_skipped", {});
      return;
    }
    mkdirSync(this.dir, { recursive: true });
    // [workstream E] Haiku router on in production; AI_ROUTER_MODEL=0 keeps the deterministic heuristic only
    if (process.env.AI_ROUTER_MODEL !== "0" && !this.classifier)
      this.classifier = makePythonClassifier((a, t) => this.execPython(a, undefined, t));
    // qayta ishga tushganda faqat "running" (jarayon o'lgan) yopiladi; navbatdagilar davom etadi
    const n = await this.prisma.aiJob
      .updateMany({
        where: { status: "running" },
        data: { status: "failed", error: "restart_recovered", finishedAt: new Date() },
      })
      .then((r) => r.count)
      .catch(() => 0);
    logger.info("ai_worker_started", { recovered: n, maxConcurrent: this.maxConcurrent });
    if (process.env.AI_WARM_ENABLED !== "0") {
      this.warmTimer = setInterval(
        () =>
          void this.warmTick().catch((e) =>
            logger.warn("ai_warm_failed", { message: String(e?.message ?? e).slice(0, 200) }),
          ),
        WARM_CHECK_MS,
      );
    }
    this.timer = setInterval(
      () =>
        void this.tick().catch((e) =>
          logger.warn("ai_tick_failed", { message: String(e?.message ?? e).slice(0, 200) }),
        ),
      2000,
    );
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.warmTimer) clearInterval(this.warmTimer);
  }

  // ───────────── qabul qilish (bot handler'idan) ─────────────

  /**
   * `out` [workstream U]: optional side channel for a reply keyboard (stop button under "accepted", "Pro'ga o'tish" under
   * the quota-denied reply) and the sent-message hook. The returned text is unchanged, so plain callers keep working.
   */
  async handleRequest(
    req: SolveRequest,
    out?: { keyboard?: InlineMarkup; onSent?: (messageId: number) => void },
  ): Promise<string> {
    const user = await this.prisma.user.upsert({
      where: { telegramId: String(req.from.id) },
      create: { telegramId: String(req.from.id), ...profileFields(req.from), language: "uz" },
      update: {},
    });
    if (user.isBlocked) return REPLY.disabled;
    // [workstream A] guard -> reply language -> intent router; non-task messages never reach the quota
    const pre = await runPreflight(
      {
        prisma: this.prisma,
        guard: this.guard,
        classifier: this.classifier,
        modelAllowed: (await this.queue.config()).enabled,
      },
      user,
      req,
    );
    if (pre.done) return pre.reply;
    // [/workstream A]
    // [workstream E] intent dispatch: solve | explain | create, each with its own daily limit (ai-quota.ts)
    const intent: QuotaIntent =
      pre.intent === "explain" || pre.intent === "create" ? pre.intent : "solve";
    const caption = req.caption.slice(0, MAX_TEXT);
    if (intent === "explain" && isPersonalDose(caption)) return DOSE_REDIRECT[pre.lang]; // personal dose question: redirect, no job, no quota
    if (pre.costUsd > 0)
      await this.recordRouterCost(user.id, pre.costUsd, pre.intent, pre.source, pre.lang);
    const q = await this.queue.enqueue(
      user.id,
      KIND_OF_INTENT[intent],
      {
        kind: req.kind,
        chatId: req.chatId,
        messageId: req.messageId,
        caption,
        intent: pre.intent, // [workstream A] stored per job
        router: pre.source,
        lang: pre.lang,
      },
      new Date(),
      { unlimited: isAdminUser(user) },
    );
    if (!q.ok) {
      if (out)
        out.keyboard = quotaDeniedKeyboard(q.reason, intent, pre.lang) as InlineMarkup | undefined; // [workstream U] "Pro'ga o'tish"
      return quotaDenyReply(q.reason, intent, pre.lang, q.plan); // [workstream P] plan-aware text
    }
    if (out) {
      // [workstream U] "To'xtatish" under the accepted reply; removed again when the job ends
      out.keyboard = stopKeyboard(q.jobId) as InlineMarkup;
      out.onSent = (messageId) => this.acks.set(q.jobId, req.chatId, messageId);
    }
    if (intent !== "solve") return REPLY.acceptedIntent(intent, q.remainingFree);
    // [/workstream E]
    if (req.kind === "photo" && req.fileId) {
      try {
        mkdirSync(this.dir, { recursive: true });
        await this.downloadFile(req.fileId, this.imagePath(q.jobId));
      } catch (e) {
        const tooBig = (e as Error).message === "too_big";
        if (out) out.keyboard = out.onSent = undefined; // [workstream U] nothing left to stop
        await this.queue.fail(q.jobId, tooBig ? "image_too_big" : "download_failed");
        return tooBig ? REPLY.tooBig : REPLY.failed;
      }
    }
    const ahead = await this.prisma.aiJob.count({
      where: { status: { in: ["queued", "running"] }, id: { not: q.jobId } },
    });
    return REPLY.accepted(q.remainingFree, ahead, this.maxConcurrent);
  }

  imagePath(jobId: string): string {
    return join(this.dir, `${jobId}.jpg`);
  }

  // ───────────── worker ─────────────

  /** Eng eski navbatdagi ishni egallaydi (queued -> running, poyga-xavfsiz). */
  async claim(): Promise<{ id: string; userId: string; meta: Record<string, any> } | null> {
    const candidates = await this.prisma.aiJob.findMany({
      where: { status: "queued" },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      take: 20,
    }); // [workstream P] Pro first, then oldest
    for (const next of candidates) {
      let meta: Record<string, any> = {};
      try {
        meta = next.meta ? JSON.parse(next.meta) : {};
      } catch {}
      // rasmli ish: rasm hali yuklab olinmagan bo'lsa (handleRequest davom etmoqda) o'tkazib yuboriladi;
      // 2 daqiqadan keyin baribir olinadi va "image_missing" bilan yopiladi
      if (
        meta.kind === "photo" &&
        !existsSync(this.imagePath(next.id)) &&
        Date.now() - next.createdAt.getTime() < IMAGE_WAIT_MS
      )
        continue;
      const r = await this.prisma.aiJob.updateMany({
        where: { id: next.id, status: "queued" },
        data: { status: "running" },
      });
      if (r.count === 1) return { id: next.id, userId: next.userId, meta };
    }
    return null;
  }

  /** Bo'sh turganda prompt keshini isitadi (sovuq ish ~2,5x qimmat). Natija faqat logga yoziladi. */
  async warmTick(now = Date.now()): Promise<"disabled" | "busy" | "skip" | "warmed"> {
    const cfg = await this.queue.config();
    const running = await this.prisma.aiJob.count({ where: { status: "running" } });
    const last = await this.prisma.aiJob.findFirst({
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, finishedAt: true },
    });
    const lastActivity = Math.max(
      last?.createdAt.getTime() ?? 0,
      last?.finishedAt?.getTime() ?? 0,
      this.lastWarmAt,
    );
    if (!cfg.enabled) return "disabled";
    if (running > 0) return "busy";
    if (!shouldWarm({ enabled: cfg.enabled, running, now, lastActivity })) return "skip";
    this.lastWarmAt = now;
    const r = await this.runWarm();
    logger.info("ai_warm", {
      cost_usd: r.cost_usd,
      calls: (r.calls ?? []).map((c: any) => ({
        stage: c.stage,
        cache_read: c.cache_read,
        cache_create: c.cache_create,
        cost: c.cost,
      })),
    });
    return "warmed";
  }

  async runWarm(): Promise<{ status: string; cost_usd?: number; calls?: any[] }> {
    return (await this.execPython(["-m", "aisolver.product", "--warm"])) as any;
  }

  async tick(): Promise<void> {
    await this.expireAwaiting().catch(() => 0);
    this.cleanDocs(); // [workstream E]
    await this.pro.expireDue().catch(() => 0); // [workstream P] throttled: marks lapsed Pro subscriptions expired
    while (this.running < this.maxConcurrent) {
      const job = await this.claim();
      if (!job) return;
      this.running += 1;
      void this.process(job).finally(() => {
        this.running -= 1;
      });
    }
  }

  /** [workstream U] runs one job inside its context: stop registry (child kill) + subject topic (thread) for every send. */
  async process(job: { id: string; userId?: string; meta: Record<string, any> }): Promise<void> {
    const ctx: JobCtx = { jobId: job.id, userId: job.userId, chatId: Number(job.meta.chatId) };
    return jobContext.run(ctx, async () => {
      try {
        ctx.ready = this.attachTopic(ctx, job.meta).catch(() => {}); // overlaps with the solve; tgCall awaits it before a threaded send
        await this.processJob(job);
      } finally {
        await ctx.ready?.catch(() => {}); // no dangling topic work after the job
        this.stops.clear(job.id);
        await this.dropStopButton(job.id);
      }
    });
  }

  /** Subject -> topic thread for this job (no-op for guest jobs, groups, unknown users). Fail-soft: plain chat. */
  private async attachTopic(ctx: JobCtx, meta: Record<string, any>): Promise<void> {
    if (meta.guest || !ctx.userId || !(Number(ctx.chatId) > 0)) return;
    await this.applySubject(
      ctx,
      pickSubject({
        routerSubject: meta.subject,
        text: String(meta.caption ?? ""),
        intent: String(meta.intent ?? "solve"),
      }),
    );
  }

  private async applySubject(ctx: JobCtx, subject: string): Promise<void> {
    if (!ctx.userId || !(Number(ctx.chatId) > 0) || ctx.subject === subject) return;
    const sub = normalizeSubject(subject) ?? "other";
    ctx.subject = sub;
    ctx.threadId = (await this.topics.threadFor(ctx.userId, Number(ctx.chatId), sub)) ?? undefined;
    const { userId, threadId } = ctx;
    ctx.onThreadGone = () => void this.topics.forget(userId, sub, threadId);
  }

  /** The "accepted" message loses its stop button once the job has ended. */
  private async dropStopButton(jobId: string): Promise<void> {
    const a = this.acks.take(jobId);
    if (a)
      await this.tgCall("editMessageReplyMarkup", {
        chat_id: a.chatId,
        message_id: a.messageId,
        reply_markup: { inline_keyboard: [] },
      }).catch(() => {});
  }

  private async processJob(job: {
    id: string;
    userId?: string;
    meta: Record<string, any>;
  }): Promise<void> {
    const chatId = Number(job.meta.chatId);
    const replyTo = Number(job.meta.messageId) || undefined;
    const img = job.meta.kind === "photo" ? this.imagePath(job.id) : null;
    let keepImage = false;
    // [workstream E] explain / create jobs run their own pipeline (text only; no scan, no Batafsil)
    if (job.meta.intent === "explain" || job.meta.intent === "create") {
      try {
        const host = guardHost(this, () => this.stops.isStopped(job.id)); // [workstream U] after a stop nothing more is sent
        await (job.meta.intent === "explain" ? runExplainJob(host, job) : runCreateJob(host, job));
      } catch (e) {
        if (this.stops.isStopped(job.id)) return; // [workstream U]
        const msg = String((e as Error).message ?? e).slice(0, 200);
        logger.warn("ai_intent_job_failed", {
          jobId: job.id,
          intent: job.meta.intent,
          message: msg,
        });
        await this.queue.fail(job.id, msg).catch(() => {});
        await this.sendText(chatId, REPLY.failed, replyTo).catch(() => {});
      }
      return;
    }
    try {
      if (img && !existsSync(img)) throw new Error("image_missing");
      let caption = String(job.meta.caption ?? "");
      let extraCost = Number(job.meta.scanCost ?? 0);
      // 1) arzon skaner: rasmda bir nechta masala bo'lsa foydalanuvchi tanlaydi (xarajat nazorati)
      if (img && !job.meta.selection && !job.meta.scanned && !/\d/.test(caption)) {
        const scan = (await this.runScan(img).catch(() => null)) as ScanResult | null;
        extraCost += Number(scan?.cost_usd ?? 0);
        if (this.stops.isStopped(job.id)) return; // [workstream U]
        const scanSubject = normalizeSubject(scan?.subject); // [workstream U] the scan sees the picture: topic follows it
        if (scanSubject && !job.meta.subject) {
          job.meta.subject = scanSubject;
          const c = jobContext.getStore();
          if (c)
            c.ready = (c.ready ?? Promise.resolve())
              .then(() => this.applySubject(c, scanSubject))
              .catch(() => {});
        }
        const problems = this.cleanProblems(scan?.problems);
        if (problems.length >= 2) {
          await this.prisma.aiJob.updateMany({
            where: { id: job.id, status: { in: ["queued", "running"] } }, // [workstream U] a stop (failed) must not be overwritten
            data: {
              status: "awaiting",
              costUsd: extraCost,
              meta: JSON.stringify({ ...job.meta, scanned: true, scanCost: extraCost, problems }),
            },
          });
          if (this.stops.isStopped(job.id)) return;
          await this.sendChoice(chatId, job.id, problems, replyTo);
          keepImage = true; // tanlovni kutayotganda rasm saqlanadi
          return;
        }
      }
      if (job.meta.selection && job.meta.selection !== "all")
        caption = `${caption}\nFaqat ${job.meta.selection} raqamli masalani yeching.`.trim();
      const prog = this.startProgress(chatId, job.id, { canStop: draftCanStop() }); // [workstream U] draft stop button
      let res: PipelineResult;
      try {
        res = await this.runPipeline(img, caption, (st) => prog.set(st));
      } finally {
        prog.stop();
      }
      if (this.stops.isStopped(job.id)) return; // [workstream U] stopped by the user: already failed + refunded, child killed
      const cost = extraCost + Number(res.cost_usd ?? 0);
      if (res.status === "error") {
        await this.queue.fail(job.id, String(res.error ?? "pipeline_error"), cost);
        await this.sendText(chatId, REPLY.failed, replyTo);
        return;
      }
      if (res.status === "solved") {
        let text = res.message ?? "";
        if (res.verified === false) {
          text +=
            "\n\n> ⚠️ Tekshiruvchi bu yechimni to'liq tasdiqlamadi. Natijani o'zingiz ham tekshirib ko'ring.";
        }
        const short = res.style === undefined || res.style === "short";
        const inlineGuest = !!job.meta.guest && !!this.guestHook?.(job.id, text); // [workstream F]
        // [workstream F2] compact 👍/👎/📤 row under EVERY solution (normal private copy: no watermark); the sent message id is kept for reactions
        let resultMsgId: number | undefined;
        if (!inlineGuest) {
          const base = short ? withPracticeButton(bfKeyboard(job.id), job.id) : undefined; // "Batafsil" under every short solution; [workstream G] + "Mashq" row
          const id = await this.sendRich(
            chatId,
            text,
            replyTo,
            withFeedbackRow(base, job.id, await this.jobUserId(job), process.env.BOT_USERNAME),
          );
          if (typeof id === "number" && id > 0) resultMsgId = id;
        }
        // [/workstream F2]
        logger.info("ai_job_cost", { jobId: job.id, provider: res.provider, cost_usd: cost });
        await this.queue.complete(job.id, cost, {
          provider: res.provider,
          // kept for the "Batafsil" button (expansion needs the short solution and the task as read)
          solution: String(res.message ?? "").slice(0, BF_MAX_SOLUTION_CHARS),
          statement: String(res.problem_statement ?? "").slice(0, BF_MAX_STATEMENT_CHARS),
          verified: res.verified !== false,
          final_answer: String(res.final_answer ?? "").slice(0, 200),
          escalated: res.escalated === true,
          models: res.models,
          style: res.style,
          reasons: (res.reasons ?? []).map((r) => String(r).slice(0, 120)).slice(0, 4),
          resultMsgId, // [workstream F2]
        });
        await this.afterSolveReferral(job.id); // [workstream F2]
        return;
      }
      // aniqlashtirish kerak / yechib bo'lmadi: foydalanuvchi urinishi qaytariladi (failed), xarajat byudjetda qoladi
      const note =
        res.message ||
        res.question ||
        "Masalani aniq o'qib bo'lmadi. Rasmni yaqinroq va aniqroq yuboring.";
      await this.sendText(chatId, note, replyTo);
      await this.queue.fail(job.id, res.status, cost);
    } catch (e) {
      if (this.stops.isStopped(job.id)) return; // [workstream U]
      const msg = String((e as Error).message ?? e).slice(0, 200);
      logger.warn("ai_job_failed", { jobId: job.id, message: msg });
      await this.queue.fail(job.id, msg).catch(() => {});
      await this.sendText(chatId, REPLY.failed, replyTo).catch(() => {});
    } finally {
      if (img && !keepImage) {
        try {
          unlinkSync(img); // foydalanuvchi rasmi ish tugagach darhol o'chiriladi
        } catch {}
      }
    }
  }

  // ───────────── tashqi chaqiruvlar (testlarda almashtiriladi) ─────────────

  /** Python quvurini ishga tushiradi; token/kalit faqat shu jarayon muhitida. */
  async runPipeline(
    imagePath: string | null,
    caption: string,
    onStage?: (stage: string) => void,
  ): Promise<PipelineResult> {
    const args = ["-m", "aisolver.product", "--text", caption];
    if (imagePath) args.push("--image", imagePath);
    return (await this.execPython(args, onStage)) as PipelineResult;
  }

  /** Arzon birinchi nazar: rasmda nechta alohida masala bor. */
  async runScan(imagePath: string): Promise<ScanResult> {
    return (await this.execPython([
      "-m",
      "aisolver.product",
      "--scan",
      "--image",
      imagePath,
    ])) as ScanResult;
  }

  // [workstream E] explain / create / router entry points (all through product.py, same provider env + --out contract)
  async runExplain(text: string, onStage?: (stage: string) => void): Promise<ExplainResult> {
    return (await this.execPython(
      ["-m", "aisolver.product", "--explain", `--text=${text}`],
      onStage,
    )) as ExplainResult;
  }

  async runCreate(
    text: string,
    o: { pages: number; outDir: string },
    onStage?: (stage: string) => void,
  ): Promise<CreateResult> {
    mkdirSync(o.outDir, { recursive: true });
    return (await this.execPython(
      [
        "-m",
        "aisolver.product",
        "--create",
        `--text=${text}`,
        "--pages",
        String(o.pages),
        "--out-dir",
        o.outDir,
      ],
      onStage,
    )) as CreateResult;
  }

  /** Router cost of a TASK message (non-task rows are written by the preflight): lands in the monthly budget as a kind=router row. */
  async recordRouterCost(
    userId: string,
    costUsd: number,
    intent: string,
    source: string,
    lang: string,
  ): Promise<void> {
    await this.prisma.aiJob
      .create({
        data: {
          userId,
          kind: "router",
          status: "failed",
          error: "router_cost",
          costUsd,
          finishedAt: new Date(),
          meta: JSON.stringify({ intent, source, lang }),
        },
      })
      .catch((e) =>
        logger.warn("ai_router_cost_failed", { message: String(e?.message ?? e).slice(0, 120) }),
      );
  }

  /** Multipart upload of a created document (JSON tgCall cannot carry files). The path was validated by checkCreateResult. */
  async sendDocument(
    chatId: number,
    path: string,
    caption: string,
    replyTo?: number,
  ): Promise<void> {
    const token = process.env.BOT_TOKEN!;
    const bytes = readFileSync(path);
    const jc = jobContext.getStore(); // [workstream U] deliver into the subject topic (plain-chat retry if the topic is gone)
    if (jc?.ready) await jc.ready;
    const r = await fetchRetry(`https://api.telegram.org/bot${token}/sendDocument`, () => {
      const form = new FormData();
      form.set("chat_id", String(chatId));
      if (jc?.threadId) form.set("message_thread_id", String(jc.threadId));
      if (caption) form.set("caption", caption);
      if (replyTo && !jc?.threadId)
        form.set(
          "reply_parameters",
          JSON.stringify({ message_id: replyTo, allow_sending_without_reply: true }),
        );
      form.set("document", new Blob([bytes]), path.split(/[\\/]/).pop() || "document");
      return { method: "POST", body: form, signal: AbortSignal.timeout(60_000) };
    });
    const j = (await r.json()) as { ok: boolean; description?: string };
    if (!j.ok && jc?.threadId && isThreadGone(j.description)) {
      jc.onThreadGone?.();
      jc.threadId = undefined;
      return this.sendDocument(chatId, path, caption, replyTo);
    }
    if (!j.ok) throw new Error(`sendDocument_failed:${String(j.description ?? "").slice(0, 80)}`);
  }

  /** Created documents older than AI_DOCS_TTL_DAYS are removed (hourly, from tick). */
  private lastDocsClean = 0;
  cleanDocs(now = Date.now()): number {
    if (now - this.lastDocsClean < DOCS_CLEAN_EVERY_MS) return 0;
    this.lastDocsClean = now;
    try {
      return cleanOldDocs(docsDirOf(this.dir), DOCS_TTL_DAYS * 86_400_000, now);
    } catch (e) {
      logger.warn("ai_docs_clean_failed", {
        message: String((e as Error).message ?? e).slice(0, 120),
      });
      return 0;
    }
  }
  // [/workstream E]

  private async execPython(
    baseArgs: string[],
    onStage?: (stage: string) => void,
    timeoutMs = PIPELINE_TIMEOUT_MS,
  ): Promise<any> {
    const envFile =
      process.env.AI_ENV_FILE || join(homedir(), ".config", "oliymat-ai", "claude-token.env");
    const secrets = existsSync(envFile) ? parseEnvFile(readFileSync(envFile, "utf8")) : {};
    // provider switch (ai_config.provider, read on every call: no deploy needed). No automatic fallback.
    const provider = normalizeProvider((await this.queue.config().catch(() => null))?.provider);
    const pe = buildProviderEnv(provider, secrets);
    if (!pe.ok) {
      await this.noteProvider(provider, false);
      return { status: "error", error: pe.error, provider };
    }
    const out = join(this.dir, `${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    const args = [...baseArgs, "--out", out];
    const tuning = Object.fromEntries(
      Object.entries(process.env).filter(
        ([k, v]) => k.startsWith("AISOLVER_") && typeof v === "string",
      ),
    ) as Record<string, string>;
    const env = {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? homedir(),
      PYTHONIOENCODING: "utf-8",
      ...tuning,
      ...pe.env,
    };
    const mask = (t: string) => maskSecrets(t, secrets);
    const res = await new Promise<any>((resolveP) => {
      const child = spawn(process.env.AI_PYTHON || "python3", args, { cwd: this.workerDir, env });
      let stderr = "";
      child.stderr.on("data", (d) => {
        const chunk = String(d);
        stderr = (stderr + chunk).slice(-800);
        for (const m of chunk.matchAll(/@@STAGE (\w+)/g)) onStage?.(m[1]);
      });
      const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
      // [workstream U] "To'xtatish": the stop registry kills this child (immediately if the stop came first)
      const jc = jobContext.getStore();
      const detach = jc ? this.stops.attach(jc.jobId, () => child.kill("SIGKILL")) : () => {};
      child.on("error", (e) => {
        clearTimeout(timer);
        detach();
        resolveP({ status: "error", error: mask(e.message) });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        detach();
        try {
          const r = JSON.parse(readFileSync(out, "utf8"));
          unlinkSync(out);
          resolveP(r);
        } catch {
          resolveP({ status: "error", error: mask(`pipeline rc=${code} ${stderr}`).slice(0, 300) });
        }
      });
    });
    res.provider = provider;
    logger.info("ai_call", {
      provider,
      status: res.status,
      cost_usd: Number(res.cost_usd ?? 0),
      mode: String(baseArgs[2] ?? "").startsWith("--") ? baseArgs[2] : "solve",
    });
    const stoppedByUser =
      !!jobContext.getStore() && this.stops.isStopped(jobContext.getStore()!.jobId); // [workstream U] a user stop is not a provider failure
    if (!stoppedByUser) await this.noteProvider(provider, res.status !== "error");
    return res;
  }

  /** Counts consecutive failures of the chosen provider; at the 3rd in a row the admins are alerted (once per streak). */
  async noteProvider(provider: AiProvider, ok: boolean): Promise<void> {
    if (!this.health.record(provider, ok)) return;
    const other = provider === "api" ? "subscription" : "api";
    await this.queue
      .alertAdmins(
        `🚨 AI provayder "${provider}" ketma-ket ${this.health.streak(provider)} marta xato berdi. Avtomatik almashtirilmaydi: tekshiring yoki admin sifatida "${other}" ga o'tkazing (node scripts/ai-config.mjs set provider ${other}).`,
      )
      .catch(() => {});
  }

  // ───────────── ko'p masalali rasm: tanlov ─────────────

  /** Model (rasm ichidagi matn!) chiqargan qiymatlar tozalanadi: belgilar va uzunlik cheklanadi. */
  cleanProblems(raw?: { n?: string; title?: string }[]): { n: string; title: string }[] {
    return (raw ?? []).slice(0, 8).map((p, i) => ({
      n:
        String(p?.n ?? "")
          .replace(/[^\p{L}\p{N}.)(\-]/gu, "")
          .slice(0, 12) || String(i + 1),
      title: String(p?.title ?? "")
        .replace(/[<>&\n\r]/g, " ")
        .slice(0, 60)
        .trim(),
    }));
  }

  async sendChoice(
    chatId: number,
    jobId: string,
    problems: { n: string; title: string }[],
    replyTo?: number,
  ): Promise<void> {
    const keyboard = [
      ...problems.map((p, i) => [
        { text: `${p.n} — ${p.title}`.slice(0, 56), callback_data: `ai:${jobId}:${i}` },
      ]),
      [
        { text: "✅ Hammasini yechish", callback_data: `ai:${jobId}:all` },
        { text: "❌ Bekor", callback_data: `ai:${jobId}:cancel` },
      ],
    ];
    const reply = replyTo
      ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } }
      : {};
    await this.tgCall("sendMessage", {
      chat_id: chatId,
      text: `🖼 Rasmda <b>${problems.length}</b> ta masala topdim. Qaysi birini yechay?`,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: keyboard },
      ...reply,
    });
  }

  /** Tanlov tugmasi: faqat ishning egasi, faqat "awaiting" holatda; ikki marta bosish bir marta ishlaydi. */
  async handleCallback(cb: {
    from: { id: number };
    data: string;
    chatId?: number;
    messageId?: number;
    replyMarkup?: Markup;
  }): Promise<{ toast?: string; edit?: string; markup?: Markup }> {
    if (cb.data.startsWith("fb:")) return this.handleFeedback(cb); // [workstream F2] 👍/👎 buttons
    if (cb.data.startsWith("lang:")) return this.handleLangCallback(cb); // [workstream A] /til buttons
    if (cb.data.startsWith(STOP_PREFIX)) return this.handleStopCallback(cb); // [workstream U] "To'xtatish" button
    if (cb.data.startsWith("bf:")) return this.handleBatafsil(cb); // "Batafsil" button (see the block at the end of the class)
    if (cb.data.startsWith("qz:")) return this.quiz.handleCallback(cb); // [workstream G] "Mashq" button
    if (cb.data.startsWith("pro:")) return this.pro.handleCallback(cb); // [workstream P] "pro:open" upsell button
    const m = /^ai:([0-9a-f-]{36}):(all|cancel|\d{1,2})$/.exec(cb.data);
    if (!m) return { toast: "Noma'lum tugma" };
    const user = await this.prisma.user.findUnique({ where: { telegramId: String(cb.from.id) } });
    const job = user
      ? await this.prisma.aiJob.findFirst({
          where: { id: m[1], userId: user.id, status: "awaiting" },
        })
      : null;
    if (!job) return { toast: "Bu tanlov muddati o'tgan yoki allaqachon bajarilgan" };
    let meta: Record<string, any> = {};
    try {
      meta = job.meta ? JSON.parse(job.meta) : {};
    } catch {}
    if (m[2] === "cancel") {
      const r = await this.prisma.aiJob.updateMany({
        where: { id: job.id, status: "awaiting" },
        data: { status: "failed", error: "cancelled", finishedAt: new Date() },
      });
      if (r.count === 1) {
        try {
          unlinkSync(this.imagePath(job.id));
        } catch {}
      }
      return { toast: "Bekor qilindi", edit: "❌ Bekor qilindi. Bepul urinishingiz qaytarildi." };
    }
    const problems: { n: string; title: string }[] = meta.problems ?? [];
    const picked = m[2] === "all" ? null : problems[Number(m[2])];
    if (m[2] !== "all" && !picked) return { toast: "Noma'lum tanlov" };
    meta.selection = picked ? picked.n : "all";
    const r = await this.prisma.aiJob.updateMany({
      where: { id: job.id, status: "awaiting" },
      data: { status: "queued", meta: JSON.stringify(meta) },
    });
    if (r.count !== 1) return { toast: "Allaqachon tanlangan" };
    const what = picked ? `<b>${picked.n}</b>-masala` : "hamma masalalar";
    return { toast: "Qabul qilindi", edit: `✅ Tanlandi: ${what}. Yechilmoqda…` };
  }

  // [workstream U] ───────────── "To'xtatish" ─────────────

  /** Inline "To'xtatish" button: only the job's owner, only while queued/running (see ai-stop.ts). */
  async handleStopCallback(cb: {
    from: { id: number };
    data: string;
    chatId?: number;
    messageId?: number;
  }): Promise<{ toast?: string; edit?: string }> {
    const jobId = parseStopData(cb.data);
    if (!jobId) return { toast: "Noma'lum tugma" };
    const o = await stopJob(this.prisma, this.stops, { telegramId: String(cb.from.id), jobId });
    this.afterStop(o);
    switch (o.kind) {
      case "stopped":
        this.acks.take(o.jobId); // the pressed message is edited by the caller (edit), no second edit needed
        return { toast: STOP_TEXT.toastStopped, edit: STOP_TEXT.stopped };
      case "already_done":
        return { toast: STOP_TEXT.alreadyDone };
      case "not_owner":
        return { toast: STOP_TEXT.notYours };
      default:
        return { toast: STOP_TEXT.gone };
    }
  }

  /** `Update.stopped_message_generation` (draft stop button). The chat id is the user's id: it can only match the user's own jobs. */
  async handleStopUpdate(r: StopRequest): Promise<StopOutcome> {
    const o = await stopJob(this.prisma, this.stops, {
      telegramId: String(r.chatId),
      draftId: r.draftId,
    });
    this.afterStop(o);
    if (o.kind === "stopped") {
      const a = this.acks.take(o.jobId);
      if (a)
        await this.tgCall("editMessageReplyMarkup", {
          chat_id: a.chatId,
          message_id: a.messageId,
          reply_markup: { inline_keyboard: [] },
        }).catch(() => {});
      await this.tgCall("sendMessage", {
        chat_id: r.chatId,
        text: STOP_TEXT.stopped,
        ...(r.threadId ? { message_thread_id: r.threadId } : {}),
      }).catch(() => {});
    }
    return o;
  }

  /** A queued job never reaches process(): its image is removed here. */
  private afterStop(o: StopOutcome): void {
    if (o.kind !== "stopped") return;
    logger.info("ai_job_stopped", { jobId: o.jobId, queued: o.wasQueued });
    if (o.wasQueued) {
      try {
        unlinkSync(this.imagePath(o.jobId));
      } catch {}
    }
  }
  // [/workstream U]

  /** [workstream A] /til tugmasi: javob yozuvini saqlaydi. Faqat ma'lum qiymatlar qabul qilinadi. */
  async handleLangCallback(cb: {
    from: { id: number };
    data: string;
  }): Promise<{ toast?: string; edit?: string }> {
    const code = cb.data.slice("lang:".length);
    if (!isReplyLang(code)) return { toast: "Noma'lum til" };
    const r = await this.prisma.user.updateMany({
      where: { telegramId: String(cb.from.id) },
      data: { replyLang: code },
    });
    if (r.count !== 1) return { toast: "Avval /start bosing" };
    const text = langChangedReply(code);
    return { toast: text, edit: text };
  }

  /** Tanlov muddati o'tgan ishlar yopiladi (urinish qaytadi, rasm o'chiriladi). */
  async expireAwaiting(now = new Date()): Promise<number> {
    const old = await this.prisma.aiJob.findMany({
      where: { status: "awaiting", createdAt: { lt: new Date(now.getTime() - CHOICE_TTL_MS) } },
      take: 20,
    });
    let n = 0;
    for (const j of old) {
      const r = await this.prisma.aiJob.updateMany({
        where: { id: j.id, status: "awaiting" },
        data: { status: "failed", error: "choice_timeout", finishedAt: now },
      });
      if (r.count === 1) {
        n++;
        try {
          unlinkSync(this.imagePath(j.id));
        } catch {}
      }
    }
    return n;
  }

  async downloadFile(fileId: string, dest: string): Promise<void> {
    const token = process.env.BOT_TOKEN!;
    const info = (await (
      await fetchRetry(`https://api.telegram.org/bot${token}/getFile`, () => ({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ file_id: fileId }),
        signal: AbortSignal.timeout(15_000),
      }))
    ).json()) as { ok: boolean; result?: { file_path?: string; file_size?: number } };
    if (!info.ok || !info.result?.file_path) throw new Error("getfile_failed");
    if ((info.result.file_size ?? 0) > MAX_IMAGE_BYTES) throw new Error("too_big");
    const r = await fetchRetry(
      `https://api.telegram.org/file/bot${token}/${info.result.file_path}`,
      () => ({ signal: AbortSignal.timeout(30_000) }),
    );
    if (!r.ok) throw new Error("download_failed");
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_IMAGE_BYTES) throw new Error("too_big");
    writeFileSync(dest, buf, { mode: 0o600 });
  }

  /** [workstream U] Telegram call with the job's topic thread applied, a plain-chat retry if the topic is gone, and a style-less retry for colored buttons. */
  private async tgCall(method: string, body: Record<string, unknown>): Promise<TgResult> {
    const jc = jobContext.getStore();
    if (jc?.ready && THREAD_METHODS.has(method)) await jc.ready; // the topic is (being) resolved in the background
    const send = (b: Record<string, unknown>) =>
      callWithStyleFallback(
        (m, x) => this.tgRaw(m, x),
        method,
        b,
        (d) => logger.warn("ai_style_rejected", { method, description: d }),
      );
    const r = await send(withThread(method, body, jc?.threadId));
    if (!r.ok && jc?.threadId && isThreadGone(r.description)) {
      logger.info("ai_topic_gone", { jobId: jc.jobId });
      jc.onThreadGone?.();
      jc.threadId = undefined;
      return send(body);
    }
    return r;
  }

  private async tgRaw(method: string, body: Record<string, unknown>): Promise<TgResult> {
    const token = process.env.BOT_TOKEN!;
    const r = await fetchRetry(`https://api.telegram.org/bot${token}/${method}`, () => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    }));
    return (await r.json()) as TgResult;
  }

  /**
   * Yechilayotganda foydalanuvchiga bosqich ko'rsatkichi: Bot API `sendMessageDraft` (30 soniyalik vaqtinchalik
   * ko'rinish, bir xil draft_id animatsiyalanadi). Yakuniy xabar yuborilganda yo'qoladi. Xatolar e'tiborsiz.
   */
  startProgress(
    chatId: number,
    jobId: string,
    o: { canStop?: boolean } = {},
  ): { set: (stage: string) => void; stop: () => void } {
    const draftId = draftIdOf(jobId); // [workstream U] shared with the stopped_message_generation lookup
    // [workstream U] stop button on the draft only for queue jobs (inside process()); "Batafsil" runs outside a job context
    const canStop = o.canStop ?? (!!jobContext.getStore() && draftCanStop());
    let text = ""; // bo'sh = "Thinking…" belgisi
    let stopped = false;
    const push = () => {
      if (!stopped) void this.sendDraft(chatId, draftId, text, canStop).catch(() => {});
    };
    push();
    const timer = setInterval(push, 15_000); // draft 30 soniya yashaydi
    return {
      set: (stage) => {
        text = STAGE_TEXT[stage] ?? text;
        push();
      },
      stop: () => {
        stopped = true;
        clearInterval(timer);
      },
    };
  }

  async sendDraft(chatId: number, draftId: number, text: string, canStop = false): Promise<void> {
    if (!process.env.BOT_TOKEN) return;
    // [workstream U] Bot API 10.3 can_stop: if Telegram does not accept it, retry once without and stop asking
    if (canStop && !this.canStopRejected) {
      const r = await this.tgCall("sendMessageDraft", {
        chat_id: chatId,
        draft_id: draftId,
        text,
        can_stop: true,
      });
      if (r.ok) return;
      if (/can_stop|unknown|unexpected|parameter/i.test(String(r.description ?? "")))
        this.canStopRejected = true;
    }
    await this.tgCall("sendMessageDraft", { chat_id: chatId, draft_id: draftId, text });
  }

  /** Rich (Markdown + formula); rad etilsa oddiy matn (zaxira). */
  async sendRich(
    chatId: number,
    markdown: string,
    replyTo?: number,
    markup?: { inline_keyboard: unknown[] },
  ): Promise<number | void> {
    const reply = replyTo
      ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } }
      : {};
    let r = await this.tgCall("sendRichMessage", {
      chat_id: chatId,
      rich_message: { markdown },
      ...reply,
      ...(markup ? { reply_markup: markup } : {}),
    });
    if (!r.ok && markup) {
      // rich messages may not accept a keyboard: keep the formatting and put the button on a tiny follow-up message
      logger.warn("ai_rich_markup_failed", {
        description: String(r.description ?? "").slice(0, 120),
      });
      r = await this.tgCall("sendRichMessage", {
        chat_id: chatId,
        rich_message: { markdown },
        ...reply,
      });
      if (r.ok)
        await this.tgCall("sendMessage", {
          chat_id: chatId,
          text: BF_TEXT.askLine,
          reply_markup: markup,
        }).catch(() => {});
    }
    if (!r.ok) {
      logger.warn("ai_rich_failed", { description: String(r.description ?? "").slice(0, 120) });
      const f = await this.tgCall("sendMessage", {
        chat_id: chatId,
        text: esc(markdown.slice(0, 3900)),
        parse_mode: "HTML",
        ...reply,
        ...(markup ? { reply_markup: markup } : {}),
      });
      return f.result?.message_id; // [workstream F2]
    }
    return r.result?.message_id; // [workstream F2] the solution message id (reactions are mapped to the job through it)
  }

  // [workstream F2] feedback / reactions / referral grant
  /** Owner of a job (the share link carries his id). */
  private async jobUserId(job: { id: string; userId?: string }): Promise<string | undefined> {
    if (job.userId) return job.userId;
    return (
      await this.prisma.aiJob
        .findUnique({ where: { id: job.id }, select: { userId: true } })
        .catch(() => null)
    )?.userId;
  }

  /** 👍/👎/reason button: owner-only, idempotent; edits only the keyboard (never the solution text). */
  async handleFeedback(cb: {
    from: { id: number };
    data: string;
    replyMarkup?: Markup;
  }): Promise<{ toast?: string; markup?: Markup }> {
    const o = await handleFeedbackCallback(this.prisma, cb.from, cb.data, process.env.BOT_USERNAME);
    if (!o.rows || !o.jobId) return { toast: o.toast };
    let base = cb.replyMarkup;
    if (!base) {
      // the update carried no keyboard: rebuild the rows of a solution message from the job
      const job = await this.prisma.aiJob.findUnique({
        where: { id: o.jobId },
        select: { meta: true },
      });
      let meta: BfMeta & { style?: string } = {};
      try {
        meta = job?.meta ? JSON.parse(job.meta) : {};
      } catch {}
      const short = (meta.style === undefined || meta.style === "short") && meta.bfState !== "done";
      base = short ? (withPracticeButton(bfKeyboard(o.jobId), o.jobId) as Markup) : undefined;
    }
    return { toast: o.toast, markup: replaceFeedbackRows(base, o.rows) };
  }

  /** Bot API `message_reaction` (bot-core onReaction). Reactions on unknown messages are ignored. */
  async handleReaction(r: ReactionInput): Promise<string> {
    return applyReaction(this.prisma, r);
  }

  /** After a solve finished: first completed solve of a bound referee => +2 bonus attempts to both sides. Never throws. */
  async afterSolveReferral(jobId: string): Promise<void> {
    try {
      const g = await maybeGrantReferralOnFirstSolve(this.prisma, jobId);
      if (!g.granted) return;
      await this.tgCall("sendMessage", {
        chat_id: Number(g.refereeTelegramId),
        text: REFERRAL_TEXT.refereeGranted(g.refereeAmount),
      }).catch(() => {});
      await this.tgCall("sendMessage", {
        chat_id: Number(g.referrerTelegramId),
        text:
          g.referrerAmount > 0
            ? REFERRAL_TEXT.referrerGranted(g.referrerAmount)
            : REFERRAL_TEXT.referrerCapped,
      }).catch(() => {});
    } catch (e) {
      logger.warn("ai_referral_grant_failed", {
        jobId,
        message: String((e as Error)?.message ?? e).slice(0, 160),
      });
    }
  }
  // [/workstream F2]

  /** Oddiy matn: model matni HTML sifatida talqin qilinmasin deb ekranlanadi. */
  async sendText(chatId: number, text: string, replyTo?: number): Promise<void> {
    const reply = replyTo
      ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } }
      : {};
    await this.tgCall("sendMessage", {
      chat_id: chatId,
      text: esc(text),
      parse_mode: "HTML",
      ...reply,
    });
  }

  // ───────────── "Batafsil" tugmasi (ai-batafsil.ts) ─────────────

  /** Python: ixcham yechimni kengaytirish (himoya + qayta urinish + noldan zaxira). Testlarda almashtiriladi. */
  async runExpand(
    statement: string,
    shortSolution: string,
    onStage?: (stage: string) => void,
  ): Promise<ExpandResult> {
    mkdirSync(this.dir, { recursive: true });
    const file = join(this.dir, `bf-${Date.now()}-${Math.random().toString(36).slice(2)}.md`);
    writeFileSync(file, shortSolution, { mode: 0o600 });
    try {
      return (await this.execPython(
        ["-m", "aisolver.product", "--expand", "--short-file", file, "--text", statement],
        onStage,
      )) as ExpandResult;
    } finally {
      try {
        unlinkSync(file);
      } catch {}
    }
  }

  /** Tugma bosildi: faqat ishning egasi; ikki marta bosish bir marta ishlaydi (meta bo'yicha CAS); kvota sarflanmaydi. */
  async handleBatafsil(cb: {
    from: { id: number };
    data: string;
    chatId?: number;
    messageId?: number;
  }): Promise<{ toast?: string }> {
    const jobId = parseBfData(cb.data);
    if (!jobId) return { toast: "Noma'lum tugma" };
    const user = await this.prisma.user.findUnique({ where: { telegramId: String(cb.from.id) } });
    const job = user
      ? await this.prisma.aiJob.findFirst({ where: { id: jobId, userId: user.id } })
      : null;
    if (!user || !job) return { toast: BF_TEXT.gone };
    let meta: BfMeta = {};
    try {
      meta = job.meta ? JSON.parse(job.meta) : {};
    } catch {}
    const now = Date.now();
    const mine = await this.prisma.aiJob.findMany({
      where: { userId: user.id, meta: { contains: '"bfState":"running"' } },
      select: { id: true, meta: true },
    });
    const userRunning = mine.filter((j) => {
      if (j.id === job.id) return false;
      try {
        return now - Number(JSON.parse(j.meta ?? "{}").bfAt ?? 0) < BF_RUNNING_STALE_MS;
      } catch {
        return false;
      }
    }).length;
    const userDayCount = await this.prisma.aiJob.count({
      where: {
        userId: user.id,
        createdAt: { gte: new Date(now - BF_TTL_MS) },
        meta: { contains: '"bfState":"done"' },
      },
    });
    const isPro = (await proPlanOf(this.prisma, user.id, new Date(now))) === "pro"; // [workstream P] Batafsil daily cap does not apply to Pro
    const d = decideBatafsil({
      status: job.status,
      createdAt: job.createdAt.getTime(),
      meta,
      now,
      userDayCount: isPro ? 0 : userDayCount,
      userRunning,
      globalRunning: this.bfRunning,
    });
    if (d.act === "deny") return { toast: d.toast };
    if ((await this.queue.extraAllowed()) !== "ok") return { toast: BF_TEXT.disabled };
    // atomic claim: only the press that still sees the exact meta it read wins
    const next: BfMeta = {
      ...meta,
      bfState: "running",
      bfAt: now,
      bfTries: Number(meta.bfTries ?? 0) + 1,
    };
    const claimed = await this.prisma.aiJob.updateMany({
      where: { id: job.id, userId: user.id, status: "done", meta: job.meta },
      data: { meta: JSON.stringify(next) },
    });
    if (claimed.count !== 1) return { toast: BF_TEXT.running };
    this.bfRunning += 1;
    void this.runBatafsil(
      job.id,
      Number(cb.chatId ?? cb.from.id),
      cb.messageId,
      String(meta.statement),
      String(meta.solution),
    )
      .catch((e) =>
        logger.warn("ai_batafsil_failed", {
          jobId: job.id,
          message: String(e?.message ?? e).slice(0, 200),
        }),
      )
      .finally(() => {
        this.bfRunning -= 1;
      });
    return { toast: BF_TEXT.started };
  }

  /** Fon ishi: kengaytirish -> yangi xabar; xarajat asl ishga qo'shiladi (byudjet hisobi). */
  async runBatafsil(
    jobId: string,
    chatId: number,
    messageId: number | undefined,
    statement: string,
    solution: string,
  ): Promise<void> {
    const prog = this.startProgress(chatId, jobId);
    let res: ExpandResult;
    try {
      res = await this.runExpand(statement, solution, (st) => prog.set(st));
    } catch (e) {
      res = { status: "error", error: String((e as Error).message ?? e).slice(0, 200) };
    } finally {
      prog.stop();
    }
    const cost = Math.max(0, Number(res.cost_usd ?? 0));
    const ok = res.status === "ok" && !!res.message;
    const cur = await this.prisma.aiJob.findUnique({
      where: { id: jobId },
      select: { meta: true },
    });
    let meta: Record<string, unknown> = {};
    try {
      meta = cur?.meta ? JSON.parse(cur.meta) : {};
    } catch {}
    meta = {
      ...meta,
      bfState: ok ? "done" : "failed",
      bfAt: Date.now(),
      bfCost: Number(meta.bfCost ?? 0) + cost,
      bfPath: res.path,
    };
    await this.prisma.aiJob.update({
      where: { id: jobId },
      data: { costUsd: { increment: cost }, meta: JSON.stringify(meta) },
    });
    logger.info("ai_batafsil_cost", {
      jobId,
      provider: res.provider,
      cost_usd: cost,
      path: res.path,
      ok,
    });
    if (ok) {
      await this.sendRich(chatId, res.message!, messageId);
      if (messageId)
        await this.tgCall("editMessageReplyMarkup", {
          chat_id: chatId,
          message_id: messageId,
          reply_markup: { inline_keyboard: [] },
        }).catch(() => {});
    } else {
      await this.sendText(
        chatId,
        Number(meta.bfTries ?? 1) >= BF_MAX_TRIES_PER_JOB ? BF_TEXT.failedFinal : BF_TEXT.failed,
        messageId,
      );
    }
  }
}
