/**
 * Practice ("Mashq") delivery: bank first, AI only fills the gap, every AI question verified by Opus (Python worker)
 * before it is stored. Plain class (no Nest decorator): AiSolveService owns one instance and supplies the two
 * external seams (python runner, Telegram call), so tests can replace them. [workstream G]
 */
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PrismaService } from "../prisma/prisma.service";
import { logger } from "../common/logger";
import type { AiQueueService } from "./ai-queue.service";
import {
  QZ_COUNT,
  QZ_RUNNING_STALE_MS,
  QZ_TEXT,
  QZ_TTL_MS,
  decidePractice,
  dedupeKey,
  guessSubjectTopic,
  latexToPlain,
  cleanExplanation,
  parseQzData,
  toPollParams,
  validatePollItem,
  type PollItem,
  type QzMeta,
} from "./application/quiz";

export interface QuizGenResult {
  status: "ok" | "empty" | "error";
  items?: {
    stem: string;
    options: string[];
    correct_indices: number[];
    explanation: string;
    verified?: boolean;
  }[];
  subject?: string;
  topic?: string;
  cost_usd?: number;
  error?: string;
  provider?: string;
}

export interface QuizDeps {
  dir: string;
  /** Runs `python -m <args>` in the worker (provider env handled by the caller). */
  exec: (args: string[], onStage?: (s: string) => void) => Promise<any>;
  tg: (
    method: string,
    body: Record<string, unknown>,
  ) => Promise<{ ok: boolean; description?: string }>;
}

interface Cb {
  from: { id: number };
  data: string;
  chatId?: number;
  messageId?: number;
}
const BANK_TYPES = ["single_choice", "multi_select"];
const BANK_SYNC_TTL_MS = 10 * 60_000;
const BANK_IMPORT_LIMIT = 300;

export class AiQuizService {
  private running = 0; // generation runs in flight
  private lastSync = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: AiQueueService,
    private readonly deps: () => QuizDeps,
  ) {}

  /** Python: generate + verify similar items. Replaced in tests. */
  async runGenerate(
    statement: string,
    solution: string,
    n: number,
    subject: string,
    topic: string,
    onStage?: (s: string) => void,
  ): Promise<QuizGenResult> {
    const d = this.deps();
    mkdirSync(d.dir, { recursive: true });
    const file = join(d.dir, `qz-${Date.now()}-${Math.random().toString(36).slice(2)}.md`);
    writeFileSync(file, solution, { mode: 0o600 });
    try {
      const args = [
        "-m",
        "aisolver.quiz",
        "--solution-file",
        file,
        "--n",
        String(n),
        "--subject",
        subject,
        "--topic",
        topic,
        "--text",
        statement,
      ];
      return (await d.exec(args, onStage)) as QuizGenResult;
    } finally {
      try {
        unlinkSync(file);
      } catch {}
    }
  }

  /** Copies matching question-bank questions (Question/Option) into practice_questions as `bank` rows. Idempotent. */
  async syncBank(subject: string, stem: string | null, now = Date.now()): Promise<number> {
    const key = `${subject}|${stem ?? ""}`;
    if (now - (this.lastSync.get(key) ?? 0) < BANK_SYNC_TTL_MS) return 0;
    this.lastSync.set(key, now);
    const rows = await this.prisma.question.findMany({
      where: {
        isActive: true,
        isDeleted: false,
        type: { in: BANK_TYPES },
        test: { module: { translations: { some: { name: { contains: subject } } } } },
        ...(stem ? { topic: { translations: { some: { name: { contains: stem } } } } } : {}),
      },
      take: BANK_IMPORT_LIMIT,
      orderBy: { id: "asc" },
      include: {
        translations: true,
        topic: { include: { translations: true } },
        test: { include: { module: { include: { translations: true } } } },
        options: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
    if (!rows.length) return 0;
    const have = new Set(
      (
        await this.prisma.practiceQuestion.findMany({
          where: { dedupeKey: { in: rows.map((r) => `bank:${r.id}`) } },
          select: { dedupeKey: true },
        })
      ).map((x) => x.dedupeKey),
    );
    let added = 0;
    for (const q of rows) {
      if (have.has(`bank:${q.id}`)) continue;
      const pick = <T extends { lang: string }>(xs: T[]) =>
        xs.find((x) => x.lang === "uz") ?? xs[0];
      const qt = pick(q.translations);
      if (!qt) continue;
      const texts = q.options.map((o) => pick(o.translations)?.text);
      if (texts.some((t) => typeof t !== "string")) continue;
      const item: PollItem = {
        stem: latexToPlain(qt.content),
        options: texts.map((t) => latexToPlain(t as string)),
        correctIds: q.options.map((o, i) => (o.isCorrect ? i : -1)).filter((i) => i >= 0),
        explanation: latexToPlain(qt.explanation ?? ""),
      };
      if (validatePollItem(item).length) continue; // does not fit a poll (too long, LaTeX left over, open answer...)
      const topicName = (q.topic && pick(q.topic.translations)?.name) || "umumiy";
      const modName = (q.test.module && pick(q.test.module.translations)?.name) || subject;
      try {
        await this.prisma.practiceQuestion.create({
          data: {
            subject: modName.toLowerCase().slice(0, 60),
            topic: topicName.toLowerCase().slice(0, 60),
            lang: "uz",
            stem: item.stem,
            options: JSON.stringify(item.options),
            correctOptionIds: JSON.stringify(item.correctIds),
            explanation: cleanExplanation(item.explanation),
            source: "bank",
            sourceRef: q.id,
            verified: true,
            dedupeKey: dedupeKey("bank", item.stem, item.options, q.id),
          },
        });
        added++;
      } catch (e) {
        logger.warn("practice_bank_import_failed", {
          message: String((e as Error).message).slice(0, 120),
        });
      }
    }
    return added;
  }

  /** Stored verified questions for the topic, least served first (rotation without per-user tracking). */
  async findStored(subject: string, stem: string | null, n: number) {
    return this.prisma.practiceQuestion.findMany({
      where: {
        verified: true,
        subject: { contains: subject },
        ...(stem ? { topic: { contains: stem } } : {}),
      },
      orderBy: [{ servedCount: "asc" }, { createdAt: "asc" }],
      take: n,
    });
  }

  async handleCallback(cb: Cb): Promise<{ toast?: string }> {
    const jobId = parseQzData(cb.data);
    if (!jobId) return { toast: "Noma'lum tugma" };
    const user = await this.prisma.user.findUnique({ where: { telegramId: String(cb.from.id) } });
    const job = user
      ? await this.prisma.aiJob.findFirst({ where: { id: jobId, userId: user.id } })
      : null;
    if (!user || !job) return { toast: QZ_TEXT.gone };
    let meta: QzMeta = {};
    try {
      meta = job.meta ? JSON.parse(job.meta) : {};
    } catch {}
    const now = Date.now();
    const guess = guessSubjectTopic(String(meta.statement ?? ""));
    await this.syncBank(guess.subject, guess.stem, now).catch((e) =>
      logger.warn("practice_sync_failed", { message: String(e?.message ?? e).slice(0, 120) }),
    );
    const stored = await this.findStored(guess.subject, guess.stem, QZ_COUNT);
    const mine = await this.prisma.aiJob.findMany({
      where: { userId: user.id, meta: { contains: '"qzState":"running"' } },
      select: { id: true, meta: true },
    });
    const userRunning = mine.filter((j) => {
      if (j.id === job.id) return false;
      try {
        return now - Number(JSON.parse(j.meta ?? "{}").qzAt ?? 0) < QZ_RUNNING_STALE_MS;
      } catch {
        return false;
      }
    }).length;
    const userDayCount = await this.prisma.aiJob.count({
      where: {
        userId: user.id,
        createdAt: { gte: new Date(now - QZ_TTL_MS) },
        meta: { contains: '"qzState":"done"' },
      },
    });
    const d = decidePractice({
      status: job.status,
      createdAt: job.createdAt.getTime(),
      meta,
      now,
      userDayCount,
      userRunning,
      globalRunning: this.running,
      bankAvailable: stored.length,
    });
    if (d.act === "deny") return { toast: d.toast };
    // atomic claim: only the press that still sees the exact meta it read wins
    const claimedMeta: QzMeta = { ...meta, qzState: "running", qzAt: now };
    const claimed = await this.prisma.aiJob.updateMany({
      where: { id: job.id, userId: user.id, status: "done", meta: job.meta },
      data: { meta: JSON.stringify(claimedMeta) },
    });
    if (claimed.count !== 1) return { toast: QZ_TEXT.running };
    const fromBank = stored.slice(0, d.fromBank);
    let generate = d.generate;
    let quotaJobId: string | null = null;
    if (generate > 0 && d.units > 0) {
      const q = await this.queue.enqueue(user.id, "practice", {
        mode: "practice",
        parent: job.id,
        units: d.units,
      });
      if (q.ok) quotaJobId = q.jobId;
      else if (fromBank.length === 0) {
        await this.release(job.id, claimedMeta, "failed");
        return { toast: q.reason === "daily_limit" ? QZ_TEXT.quota : QZ_TEXT.disabled };
      } else generate = 0; // no quota/budget: serve what the bank has
    }
    if (generate > 0) this.running += 1;
    const chatId = Number(cb.chatId ?? cb.from.id);
    void this.deliver(job.id, claimedMeta, chatId, guess, fromBank, generate, quotaJobId)
      .catch((e) =>
        logger.warn("practice_failed", {
          jobId: job.id,
          message: String(e?.message ?? e).slice(0, 200),
        }),
      )
      .finally(() => {
        if (generate > 0) this.running -= 1;
      });
    return { toast: generate > 0 ? QZ_TEXT.started : QZ_TEXT.startedBank };
  }

  private async release(
    jobId: string,
    meta: QzMeta,
    state: "done" | "failed",
    extra: Record<string, unknown> = {},
  ) {
    // merge into the CURRENT meta: the Batafsil button may have written its own keys meanwhile
    const cur = await this.prisma.aiJob.findUnique({
      where: { id: jobId },
      select: { meta: true },
    });
    let base: QzMeta = meta;
    try {
      if (cur?.meta) base = JSON.parse(cur.meta);
    } catch {}
    await this.prisma.aiJob.update({
      where: { id: jobId },
      data: { meta: JSON.stringify({ ...base, qzState: state, qzAt: Date.now(), ...extra }) },
    });
  }

  /** Background: generate the gap (if any), store verified AI items, send polls, close the quota job. */
  private async deliver(
    jobId: string,
    meta: QzMeta,
    chatId: number,
    guess: ReturnType<typeof guessSubjectTopic>,
    bank: {
      id: string;
      stem: string;
      options: string;
      correctOptionIds: string;
      explanation: string;
    }[],
    generate: number,
    quotaJobId: string | null,
  ): Promise<void> {
    const rows: { id: string; item: PollItem }[] = bank.map((b) => ({
      id: b.id,
      item: {
        stem: b.stem,
        options: JSON.parse(b.options),
        correctIds: JSON.parse(b.correctOptionIds),
        explanation: b.explanation,
      },
    }));
    let cost = 0;
    let err: string | null = null;
    if (generate > 0) {
      if (quotaJobId) await this.queue.start(quotaJobId);
      let res: QuizGenResult;
      try {
        res = await this.runGenerate(
          String(meta.statement),
          String(meta.solution ?? ""),
          generate,
          guess.subject,
          guess.topic ?? "",
        );
      } catch (e) {
        res = { status: "error", error: String((e as Error).message ?? e).slice(0, 200) };
      }
      cost = Math.max(0, Number(res.cost_usd ?? 0));
      if (res.status === "ok") {
        for (const it of res.items ?? []) {
          if (it.verified !== true) continue; // never trust an unverified item, whatever the worker says
          const item: PollItem = {
            stem: it.stem,
            options: it.options,
            correctIds: it.correct_indices,
            explanation: it.explanation,
          };
          if (validatePollItem(item).length) continue;
          const key = dedupeKey("ai", item.stem, item.options);
          const topic = (guess.topic ?? String(res.topic ?? "umumiy")).toLowerCase().slice(0, 60);
          const subject = (guess.subject || String(res.subject ?? "matematika"))
            .toLowerCase()
            .slice(0, 60);
          const saved = await this.prisma.practiceQuestion
            .create({
              data: {
                subject,
                topic,
                lang: "uz",
                stem: item.stem,
                options: JSON.stringify(item.options),
                correctOptionIds: JSON.stringify(item.correctIds),
                explanation: cleanExplanation(item.explanation),
                source: "ai",
                verified: true,
                dedupeKey: key,
              },
            })
            .catch(() => this.prisma.practiceQuestion.findUnique({ where: { dedupeKey: key } }));
          if (saved) rows.push({ id: saved.id, item });
        }
      } else err = res.error ?? res.status;
    }
    let sent = 0;
    if (rows.length) {
      await this.deps()
        .tg("sendMessage", { chat_id: chatId, text: QZ_TEXT.intro(rows.length) })
        .catch(() => {});
      for (const r of rows) {
        const out = await this.deps()
          .tg("sendPoll", toPollParams(chatId, r.item))
          .catch(() => ({ ok: false }));
        if (out.ok) {
          sent++;
          await this.prisma.practiceQuestion
            .update({ where: { id: r.id }, data: { servedCount: { increment: 1 } } })
            .catch(() => {});
        }
      }
    }
    const ok = sent > 0;
    logger.info("practice_done", {
      jobId,
      fromBank: bank.length,
      generated: Math.max(0, rows.length - bank.length),
      sent,
      cost_usd: cost,
    });
    await this.release(jobId, meta, ok ? "done" : "failed", { qzSent: sent, qzCost: cost });
    if (quotaJobId) {
      if (ok) await this.queue.complete(quotaJobId, cost, { sent });
      else await this.queue.fail(quotaJobId, err ?? "no_poll_sent", cost); // failed jobs are not counted: the attempt is refunded
    }
    if (!ok)
      await this.deps()
        .tg("sendMessage", { chat_id: chatId, text: QZ_TEXT.failed })
        .catch(() => {});
  }
}
