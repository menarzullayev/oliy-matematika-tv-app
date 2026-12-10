/**
 * "Kun masalasi": scheduled channel posts (08:00 problem, 20:00 reveal, Asia/Tashkent). [workstream K]
 * Feature is OFF while DAILY_CHANNEL_ID is unset. All model work goes through the Python worker (`aisolver.daily`); the cost is booked
 * as a system `daily` job (bypasses user quotas, still bound by the enabled flag and the monthly budget). See ai-daily.ts for the day's
 * timeline and the crash-safety contract (claim in the database BEFORE every Telegram send).
 */
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DailyPost } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { logger } from "../common/logger";
import { AiQueueService } from "./ai-queue.service";
import { AiSolveService } from "./ai-solve.service";
import {
  DAILY_SYSTEM_TELEGRAM_ID,
  DAILY_TEXT,
  MAX_POST_CHARS,
  PREVIOUS_LIMIT,
  dailyKeyboard,
  decideDaily,
  isDailyDate,
  normStem,
  parseChannelId,
  tashkentDate,
  tashkentMinutes,
  type DailyAct,
} from "./application/daily";

export interface DailyGenResult {
  status: "ok" | "empty" | "error";
  date?: string;
  subject?: string;
  topic?: string;
  statement?: string;
  post_text?: string;
  solution?: string;
  final_answer?: string;
  verified?: boolean;
  cost_usd?: number;
  reason?: string;
  error?: string;
}

export interface TgResult {
  ok: boolean;
  description?: string;
  result?: { message_id?: number };
}

export interface DailyDeps {
  /** Runs `python <args>` in the worker with the provider env (the worker appends --out). */
  exec: (args: string[], timeoutMs: number) => Promise<any>;
  /** ONE attempt, no retries: a transport error throws (the outcome is then unknown = "uncertain"). */
  tg: (method: string, body: Record<string, unknown>) => Promise<TgResult>;
  botUsername: () => string;
  channelId: () => string; // "" = feature off
}

export type DailyOutcome =
  | "off"
  | "none"
  | "generated"
  | "generate_failed"
  | "posted"
  | "revealed"
  | "skipped"
  | "recovered"
  | "blocked_disabled"
  | "blocked_budget"
  | "send_failed"
  | "uncertain"
  | "exists";

const GEN_TIMEOUT_MS = 20 * 60_000; // two attempts of generate + solve + verify
const BLOCK_MS = 10 * 60_000; // after a budget/disabled refusal do not ask again for this long

/** Raised when Telegram may or may not have received the message. */
class Uncertain extends Error {}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

@Injectable()
export class AiDailyService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private blockedUntil = 0;
  private systemUserId: string | null = null;
  /** Seams (replaced in tests). Defaults use the real worker and the Bot API. */
  deps: DailyDeps = {
    // execPython is private in AiSolveService (owned by another workstream): bracket access keeps provider switch + health tracking
    exec: (args, timeoutMs) => (this.solve as any).execPython(args, undefined, timeoutMs),
    tg: async (method, body) => {
      const token = process.env.BOT_TOKEN;
      if (!token) throw new Error("no_bot_token");
      const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
      return (await r.json()) as TgResult;
    },
    botUsername: () => process.env.BOT_USERNAME || "OliyMatematikaTVbot",
    channelId: () => parseChannelId(process.env.DAILY_CHANNEL_ID),
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: AiQueueService,
    private readonly solve: AiSolveService,
  ) {}

  get dir(): string {
    return this.solve.dir;
  }

  onModuleInit(): void {
    if (!this.deps.channelId()) {
      logger.info("daily_off", {});
      return;
    }
    const every = Math.max(5_000, Number(process.env.DAILY_TICK_MS ?? 60_000));
    this.timer = setInterval(
      () =>
        void this.tick().catch((e) =>
          logger.warn("daily_tick_failed", { message: String(e?.message ?? e).slice(0, 200) }),
        ),
      every,
    );
    this.timer.unref?.();
    logger.info("daily_started", { everyMs: every });
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ───────────── scheduler ─────────────

  /** One scheduler pass for the current Tashkent date. Overlapping passes are dropped (a generation takes minutes). */
  async tick(now = new Date()): Promise<DailyOutcome> {
    if (this.busy) return "none";
    this.busy = true;
    try {
      return await this.runOnce(tashkentDate(now), { now });
    } finally {
      this.busy = false;
    }
  }

  /** The step due for `date` (or the one the owner forces). Safe to call repeatedly: every step is claimed atomically. */
  async runOnce(
    date: string,
    o: { now?: Date; force?: boolean; forceReveal?: boolean } = {},
  ): Promise<DailyOutcome> {
    if (!isDailyDate(date)) throw new Error("bad_date");
    const channel = this.deps.channelId();
    if (!channel) return "off";
    const now = o.now ?? new Date();
    if (o.force) await this.resetForForce(date);
    const row = await this.prisma.dailyPost.findUnique({ where: { date } });
    const act = decideDaily({
      minutes: tashkentMinutes(now),
      nowMs: now.getTime(),
      row: row && {
        status: row.status,
        attempts: row.attempts,
        updatedAt: row.updatedAt.getTime(),
        postedAt: row.postedAt?.getTime() ?? null,
        error: row.error,
      },
      force: o.force,
      forceReveal: o.forceReveal,
    });
    return this.perform(act, date, row, channel, now);
  }

  private async perform(
    act: DailyAct,
    date: string,
    row: DailyPost | null,
    channel: string,
    now: Date,
  ): Promise<DailyOutcome> {
    switch (act.act) {
      case "none":
        return "none";
      case "generate":
      case "retry":
        if (now.getTime() < this.blockedUntil) return "none";
        return this.generate(date, act.act === "retry", now);
      case "post":
        return this.sendProblem(row!, channel, now);
      case "reveal":
        return this.sendReveal(row!, channel);
      case "skip": {
        const r = await this.prisma.dailyPost.updateMany({
          where: { id: row!.id, status: "ready" },
          data: { status: "skipped", error: "too_late" },
        });
        if (r.count) await this.queue.alertAdmins(DAILY_TEXT.alertSkipped(date));
        return "skipped";
      }
      case "recover":
        return this.recover(row!, act.step);
    }
  }

  // ───────────── generation ─────────────

  private async ensureSystemUser(): Promise<string> {
    if (this.systemUserId) return this.systemUserId;
    const u = await this.prisma.user.upsert({
      where: { telegramId: DAILY_SYSTEM_TELEGRAM_ID },
      create: {
        telegramId: DAILY_SYSTEM_TELEGRAM_ID,
        fullName: "Kun masalasi (tizim)",
        isBlocked: true,
        notifyOptOut: true,
        language: "uz",
      },
      update: {},
    });
    return (this.systemUserId = u.id);
  }

  private async previousStatements(date: string): Promise<string[]> {
    const rows = await this.prisma.dailyPost.findMany({
      where: { statement: { not: "" }, date: { not: date } },
      orderBy: { date: "desc" },
      take: PREVIOUS_LIMIT,
      select: { statement: true },
    });
    return rows.map((r) => r.statement).reverse();
  }

  /** Python call. `previous` goes through a private temp file (no argument-length limit, no shell). */
  private async runPython(date: string, previous: string[]): Promise<DailyGenResult> {
    mkdirSync(this.dir, { recursive: true });
    const file = join(this.dir, `daily-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(file, JSON.stringify(previous), { mode: 0o600 });
    try {
      return (await this.deps.exec(
        ["-m", "aisolver.daily", "--date", date, "--previous-file", file],
        GEN_TIMEOUT_MS,
      )) as DailyGenResult;
    } finally {
      try {
        unlinkSync(file);
      } catch {}
    }
  }

  /** Python output is checked again here: nothing unverified, empty or oversized (or a repeat of an earlier post) is ever stored. */
  static acceptable(res: DailyGenResult, previous: string[]): string | null {
    if (res.status !== "ok") return res.error ?? res.reason ?? res.status;
    if (res.verified !== true) return "not_verified";
    const stmt = String(res.statement ?? "").trim();
    const post = String(res.post_text ?? "").trim();
    const sol = String(res.solution ?? "").trim();
    if (!stmt || !post || !sol) return "empty_fields";
    if (post.length > MAX_POST_CHARS || sol.length > 19_000) return "too_long";
    if (previous.some((p) => normStem(p) === normStem(stmt))) return "duplicate";
    return null;
  }

  private async generate(date: string, retry: boolean, now: Date): Promise<DailyOutcome> {
    // 1. claim the date (unique): only one generator can ever hold it
    let claimedRowId: string;
    if (retry) {
      const row = await this.prisma.dailyPost.findUnique({ where: { date } });
      const r = await this.prisma.dailyPost.updateMany({
        where: { date, status: "failed" },
        data: { status: "generating", attempts: { increment: 1 }, error: null },
      });
      if (!r.count || !row) return "exists";
      claimedRowId = row.id;
    } else {
      try {
        claimedRowId = (
          await this.prisma.dailyPost.create({ data: { date, status: "generating", attempts: 1 } })
        ).id;
      } catch {
        return "exists"; // unique(date): another pass/instance already owns this date
      }
    }
    const release = async (reason: string) => {
      // nothing was spent: put the row back exactly as it was (new row: delete; retry: failed again, allowance not burned)
      if (retry)
        await this.prisma.dailyPost.update({
          where: { id: claimedRowId },
          data: { status: "failed", attempts: { decrement: 1 }, error: reason },
        });
      else await this.prisma.dailyPost.delete({ where: { id: claimedRowId } });
    };
    // 2. quota/budget/enabled gate (system job, user quotas bypassed)
    let jobId: string;
    try {
      const q = await this.queue.enqueue(await this.ensureSystemUser(), "daily", { date }, now, {
        unlimited: true,
      });
      if (!q.ok) {
        await release(`queue_${q.reason}`);
        this.blockedUntil = now.getTime() + BLOCK_MS;
        logger.info("daily_blocked", { date, reason: q.reason });
        return q.reason === "budget" ? "blocked_budget" : "blocked_disabled";
      }
      jobId = q.jobId;
    } catch (e) {
      await release("queue_error").catch(() => {});
      throw e;
    }
    // 3. generate + verify
    await this.queue.start(jobId);
    let res: DailyGenResult;
    let previous: string[] = [];
    try {
      previous = await this.previousStatements(date);
      res = await this.runPython(date, previous);
    } catch (e) {
      res = { status: "error", error: String((e as Error)?.message ?? e).slice(0, 200) };
    }
    const cost = Math.max(0, Number(res.cost_usd ?? 0)) || 0;
    const bad = AiDailyService.acceptable(res, previous);
    if (bad) {
      await this.prisma.dailyPost.update({
        where: { id: claimedRowId },
        data: { status: "failed", error: bad.slice(0, 300), costUsd: { increment: cost } },
      });
      await this.queue.fail(jobId, bad, cost);
      await this.queue.alertAdmins(DAILY_TEXT.alertFailed(date, bad.slice(0, 160))).catch(() => {});
      logger.warn("daily_generate_failed", { date, reason: bad.slice(0, 120), cost_usd: cost });
      return "generate_failed";
    }
    await this.prisma.dailyPost.update({
      where: { id: claimedRowId },
      data: {
        status: "ready",
        error: null,
        costUsd: { increment: cost },
        subject: String(res.subject ?? "matematika").slice(0, 60),
        topic: String(res.topic ?? "").slice(0, 60),
        statement: String(res.statement).trim(),
        postText: String(res.post_text).trim(),
        solution: String(res.solution).trim(),
      },
    });
    await this.queue.complete(jobId, cost, { date, topic: res.topic });
    logger.info("daily_generated", { date, cost_usd: cost });
    return "generated";
  }

  /** Owner's dry run: generates (cost is booked) but touches neither daily_posts nor Telegram. */
  async dryRun(
    date: string,
    now = new Date(),
  ): Promise<{ ok: boolean; reason?: string; result?: DailyGenResult }> {
    if (!isDailyDate(date)) throw new Error("bad_date");
    const q = await this.queue.enqueue(
      await this.ensureSystemUser(),
      "daily",
      { date, dryRun: true },
      now,
      { unlimited: true },
    );
    if (!q.ok) return { ok: false, reason: q.reason };
    await this.queue.start(q.jobId);
    let res: DailyGenResult;
    try {
      res = await this.runPython(date, await this.previousStatements(date));
    } catch (e) {
      res = { status: "error", error: String((e as Error)?.message ?? e).slice(0, 200) };
    }
    const cost = Math.max(0, Number(res.cost_usd ?? 0)) || 0;
    if (res.status === "ok") await this.queue.complete(q.jobId, cost, { date, dryRun: true });
    else await this.queue.fail(q.jobId, res.error ?? res.reason ?? res.status, cost);
    return { ok: res.status === "ok", result: res };
  }

  // ───────────── sending ─────────────

  /** Rich message first (formulas), plain HTML-escaped text as the fallback. A transport error throws Uncertain. */
  private async sendRich(
    chat: string,
    markdown: string,
    extra: Record<string, unknown>,
  ): Promise<{ ok: boolean; messageId?: number; description?: string }> {
    try {
      let r = await this.deps.tg("sendRichMessage", {
        chat_id: chat,
        rich_message: { markdown },
        ...extra,
      });
      if (!r.ok) {
        logger.warn("daily_rich_failed", {
          description: String(r.description ?? "").slice(0, 120),
        });
        r = await this.deps.tg("sendMessage", {
          chat_id: chat,
          text: esc(markdown.slice(0, MAX_POST_CHARS)),
          parse_mode: "HTML",
          ...extra,
        });
      }
      return { ok: r.ok, messageId: r.result?.message_id, description: r.description };
    } catch (e) {
      throw new Uncertain(String((e as Error)?.message ?? e).slice(0, 120));
    }
  }

  private async sendProblem(row: DailyPost, channel: string, now: Date): Promise<DailyOutcome> {
    // claim BEFORE sending: a crash after this line leaves `posting`, never a second post
    const c = await this.prisma.dailyPost.updateMany({
      where: { id: row.id, status: "ready" },
      data: { status: "posting" },
    });
    if (!c.count) return "none";
    try {
      const markup = dailyKeyboard(this.deps.botUsername(), row.date);
      const r = await this.sendRich(channel, row.postText, markup ? { reply_markup: markup } : {});
      if (!r.ok) return this.sendRefused(row, "ready", "problem", r.description);
      await this.prisma.dailyPost.update({
        where: { id: row.id },
        data: {
          status: "posted",
          channelMessageId: r.messageId ?? null,
          postedAt: now,
          error: null,
        },
      });
      logger.info("daily_posted", { date: row.date, messageId: r.messageId ?? null });
      return "posted";
    } catch (e) {
      return this.markUncertain(row, "problem", e);
    }
  }

  private async sendReveal(row: DailyPost, channel: string): Promise<DailyOutcome> {
    const c = await this.prisma.dailyPost.updateMany({
      where: { id: row.id, status: "posted" },
      data: { status: "revealing" },
    });
    if (!c.count) return "none";
    try {
      const reply = row.channelMessageId
        ? {
            reply_parameters: {
              message_id: row.channelMessageId,
              allow_sending_without_reply: true,
            },
          }
        : {};
      const r = await this.sendRich(channel, row.solution, reply);
      if (!r.ok) return this.sendRefused(row, "posted", "yechim", r.description);
      await this.prisma.dailyPost.update({
        where: { id: row.id },
        data: { status: "revealed", revealMessageId: r.messageId ?? null, error: null },
      });
      logger.info("daily_revealed", { date: row.date, messageId: r.messageId ?? null });
      return "revealed";
    } catch (e) {
      return this.markUncertain(row, "yechim", e);
    }
  }

  /** Telegram answered "no": nothing was sent, so the step goes back to its previous state and retries after a pause. */
  private async sendRefused(
    row: DailyPost,
    back: "ready" | "posted",
    step: string,
    description?: string,
  ): Promise<DailyOutcome> {
    const why = String(description ?? "refused").slice(0, 120);
    await this.prisma.dailyPost.update({
      where: { id: row.id },
      data: { status: back, error: `send_failed:${why}` },
    });
    if (!row.error)
      await this.queue.alertAdmins(DAILY_TEXT.alertSend(row.date, step, why)).catch(() => {}); // alert once per streak
    return "send_failed";
  }

  private async markUncertain(row: DailyPost, step: string, e: unknown): Promise<DailyOutcome> {
    await this.prisma.dailyPost.update({
      where: { id: row.id },
      data: {
        status: "uncertain",
        error: `${step}_uncertain:${String((e as Error)?.message ?? e).slice(0, 100)}`,
      },
    });
    await this.queue.alertAdmins(DAILY_TEXT.alertUncertain(row.date, step)).catch(() => {});
    logger.warn("daily_send_uncertain", { date: row.date, step });
    return "uncertain";
  }

  /** A step claimed by a process that died. Sending never repeats by itself (it may already be in the channel). */
  private async recover(
    row: DailyPost,
    step: "generating" | "posting" | "revealing",
  ): Promise<DailyOutcome> {
    if (step === "generating") {
      const r = await this.prisma.dailyPost.updateMany({
        where: { id: row.id, status: "generating" },
        data: { status: "failed", error: "stuck_recovered" },
      });
      if (r.count)
        await this.queue
          .alertAdmins(DAILY_TEXT.alertFailed(row.date, "jarayon uzilib qoldi"))
          .catch(() => {});
      return "recovered";
    }
    const label = step === "posting" ? "problem" : "yechim";
    const r = await this.prisma.dailyPost.updateMany({
      where: { id: row.id, status: step },
      data: { status: "uncertain", error: `${label}_uncertain:stuck_recovered` },
    });
    if (r.count)
      await this.queue.alertAdmins(DAILY_TEXT.alertUncertain(row.date, label)).catch(() => {});
    return "recovered";
  }

  /** `--force` (owner): clear a stuck/uncertain/skipped state of THIS date so the step can run again. Posted/revealed rows are never reset. */
  private async resetForForce(date: string): Promise<void> {
    const row = await this.prisma.dailyPost.findUnique({ where: { date } });
    if (!row) return;
    if (row.status === "generating" && Date.now() - row.updatedAt.getTime() > 60_000) {
      await this.prisma.dailyPost.update({
        where: { id: row.id },
        data: { status: "failed", error: "forced" },
      }); // decideDaily(force) then retries
    } else if (
      row.status === "skipped" ||
      (row.status === "uncertain" && row.channelMessageId === null)
    ) {
      if (row.solution)
        await this.prisma.dailyPost.update({
          where: { id: row.id },
          data: { status: "ready", error: null },
        });
    } else if (row.status === "uncertain") {
      await this.prisma.dailyPost.update({
        where: { id: row.id },
        data: { status: "posted", error: null },
      });
    }
  }
}
