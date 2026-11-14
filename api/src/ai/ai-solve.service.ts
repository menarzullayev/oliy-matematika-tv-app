import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { SolveRequest } from "@malakapro/bot-core";
import { PrismaService } from "../prisma/prisma.service";
import { logger } from "../common/logger";
import { profileFields } from "../auth/telegram-profile";
import { AiQueueService } from "./ai-queue.service";

/** Python quvuri (`ai-worker/aisolver/product.py`) natijasi. */
export interface PipelineResult {
  status: "solved" | "need_clarification" | "cannot_solve" | "solution_is_correct" | "error";
  message?: string;
  question?: string;
  verified?: boolean;
  reasons?: string[];
  final_answer?: string;
  cost_usd?: number;
  error?: string;
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_TEXT = 4000;
const PIPELINE_TIMEOUT_MS = 15 * 60_000;
const IMAGE_WAIT_MS = 2 * 60_000;
const AVG_JOB_S = 90; // taxminiy bitta ish davomiyligi (navbat vaqtini baholash uchun)
const STAGE_TEXT: Record<string, string> = {
  solve: "📖 Masala o'qilmoqda va yechilmoqda…",
  repair: "✍️ Yechim telefon uchun tartiblanmoqda…",
  verify: "🔎 Yechim mustaqil tekshirilmoqda…",
};

const REPLY = {
  accepted: (left: number, ahead = 0, concurrency = 2) => {
    const eta = Math.max(1, Math.ceil(((ahead / concurrency + 1) * AVG_JOB_S) / 60));
    const where = ahead > 0 ? `Navbatda ${ahead + 1}-o'rindasiz, taxminan ${eta}–${eta + 1} daqiqa.` : "Yechim taxminan 1–2 daqiqada keladi.";
    return `⏳ Qabul qilindi. ${where}\nBugun yana <b>${left}</b> ta bepul urinish qoldi.`;
  },
  disabled: "Bu xizmat hali yoqilmagan. Tez orada ishga tushadi.",
  daily: "Bugungi bepul limit tugadi. Ertaga qayta urinib ko'ring.",
  budget: "Xizmat vaqtincha to'xtatilgan. Keyinroq urinib ko'ring.",
  tooBig: "Rasm juda katta (8 MB dan oshmasin). Kichikroq rasm yuboring.",
  failed: "Kechirasiz, bu safar yechim chiqmadi. Bepul urinishingiz qaytarildi, qayta yuboring.",
};

export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Tarmoq xatosida (masalan Telegram yopgan keep-alive ulanish) qayta uriniladi; HTTP javobi qaytsa — qaytariladi. */
export async function fetchRetry(url: string, init: () => RequestInit, tries = 3): Promise<Response> {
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
  private running = 0;
  private readonly maxConcurrent = Math.max(1, Number(process.env.AI_MAX_CONCURRENT ?? 2));
  readonly dir = process.env.AI_STORAGE_DIR || resolve(__dirname, "../../storage/ai");
  readonly workerDir = process.env.AI_WORKER_DIR || resolve(__dirname, "../../../ai-worker");

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: AiQueueService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.AI_WORKER_ENABLED !== "1") {
      logger.info("ai_worker_skipped", {});
      return;
    }
    mkdirSync(this.dir, { recursive: true });
    // qayta ishga tushganda faqat "running" (jarayon o'lgan) yopiladi; navbatdagilar davom etadi
    const n = await this.prisma.aiJob
      .updateMany({ where: { status: "running" }, data: { status: "failed", error: "restart_recovered", finishedAt: new Date() } })
      .then((r) => r.count)
      .catch(() => 0);
    logger.info("ai_worker_started", { recovered: n, maxConcurrent: this.maxConcurrent });
    this.timer = setInterval(() => void this.tick().catch((e) => logger.warn("ai_tick_failed", { message: String(e?.message ?? e).slice(0, 200) })), 2000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ───────────── qabul qilish (bot handler'idan) ─────────────

  async handleRequest(req: SolveRequest): Promise<string> {
    const user = await this.prisma.user.upsert({
      where: { telegramId: String(req.from.id) },
      create: { telegramId: String(req.from.id), ...profileFields(req.from), language: "uz" },
      update: {},
    });
    if (user.isBlocked) return REPLY.disabled;
    const caption = req.caption.slice(0, MAX_TEXT);
    const q = await this.queue.enqueue(user.id, "image_solve", {
      kind: req.kind,
      chatId: req.chatId,
      messageId: req.messageId,
      caption,
    });
    if (!q.ok) return q.reason === "daily_limit" ? REPLY.daily : q.reason === "budget" ? REPLY.budget : REPLY.disabled;
    if (req.kind === "photo" && req.fileId) {
      try {
        mkdirSync(this.dir, { recursive: true });
        await this.downloadFile(req.fileId, this.imagePath(q.jobId));
      } catch (e) {
        const tooBig = (e as Error).message === "too_big";
        await this.queue.fail(q.jobId, tooBig ? "image_too_big" : "download_failed");
        return tooBig ? REPLY.tooBig : REPLY.failed;
      }
    }
    const ahead = await this.prisma.aiJob.count({ where: { status: { in: ["queued", "running"] }, id: { not: q.jobId } } });
    return REPLY.accepted(q.remainingFree, ahead, this.maxConcurrent);
  }

  imagePath(jobId: string): string {
    return join(this.dir, `${jobId}.jpg`);
  }

  // ───────────── worker ─────────────

  /** Eng eski navbatdagi ishni egallaydi (queued -> running, poyga-xavfsiz). */
  async claim(): Promise<{ id: string; userId: string; meta: Record<string, any> } | null> {
    const candidates = await this.prisma.aiJob.findMany({ where: { status: "queued" }, orderBy: { createdAt: "asc" }, take: 20 });
    for (const next of candidates) {
      let meta: Record<string, any> = {};
      try {
        meta = next.meta ? JSON.parse(next.meta) : {};
      } catch {}
      // rasmli ish: rasm hali yuklab olinmagan bo'lsa (handleRequest davom etmoqda) o'tkazib yuboriladi;
      // 2 daqiqadan keyin baribir olinadi va "image_missing" bilan yopiladi
      if (meta.kind === "photo" && !existsSync(this.imagePath(next.id)) && Date.now() - next.createdAt.getTime() < IMAGE_WAIT_MS) continue;
      const r = await this.prisma.aiJob.updateMany({ where: { id: next.id, status: "queued" }, data: { status: "running" } });
      if (r.count === 1) return { id: next.id, userId: next.userId, meta };
    }
    return null;
  }

  async tick(): Promise<void> {
    while (this.running < this.maxConcurrent) {
      const job = await this.claim();
      if (!job) return;
      this.running += 1;
      void this.process(job).finally(() => {
        this.running -= 1;
      });
    }
  }

  async process(job: { id: string; meta: Record<string, any> }): Promise<void> {
    const chatId = Number(job.meta.chatId);
    const replyTo = Number(job.meta.messageId) || undefined;
    const img = job.meta.kind === "photo" ? this.imagePath(job.id) : null;
    try {
      if (img && !existsSync(img)) throw new Error("image_missing");
      const prog = this.startProgress(chatId, job.id);
      let res: PipelineResult;
      try {
        res = await this.runPipeline(img, String(job.meta.caption ?? ""), (st) => prog.set(st));
      } finally {
        prog.stop();
      }
      const cost = Number(res.cost_usd ?? 0);
      if (res.status === "error") {
        await this.queue.fail(job.id, String(res.error ?? "pipeline_error"), cost);
        await this.sendText(chatId, REPLY.failed, replyTo);
        return;
      }
      if (res.status === "solved") {
        let text = res.message ?? "";
        if (res.verified === false) {
          text += "\n\n> ⚠️ Tekshiruvchi bu yechimni to'liq tasdiqlamadi. Natijani o'zingiz ham tekshirib ko'ring.";
        }
        await this.sendRich(chatId, text, replyTo);
        await this.queue.complete(job.id, cost, {
          verified: res.verified !== false,
          final_answer: String(res.final_answer ?? "").slice(0, 200),
          reasons: (res.reasons ?? []).map((r) => String(r).slice(0, 120)).slice(0, 4),
        });
        return;
      }
      // aniqlashtirish kerak / yechib bo'lmadi: foydalanuvchi urinishi qaytariladi (failed), xarajat byudjetda qoladi
      const note = res.message || res.question || "Masalani aniq o'qib bo'lmadi. Rasmni yaqinroq va aniqroq yuboring.";
      await this.sendText(chatId, note, replyTo);
      await this.queue.fail(job.id, res.status, cost);
    } catch (e) {
      const msg = String((e as Error).message ?? e).slice(0, 200);
      logger.warn("ai_job_failed", { jobId: job.id, message: msg });
      await this.queue.fail(job.id, msg).catch(() => {});
      await this.sendText(chatId, REPLY.failed, replyTo).catch(() => {});
    } finally {
      if (img) {
        try {
          unlinkSync(img); // foydalanuvchi rasmi ish tugagach darhol o'chiriladi
        } catch {}
      }
    }
  }

  // ───────────── tashqi chaqiruvlar (testlarda almashtiriladi) ─────────────

  /** Python quvurini ishga tushiradi; token/kalit faqat shu jarayon muhitida. */
  async runPipeline(imagePath: string | null, caption: string, onStage?: (stage: string) => void): Promise<PipelineResult> {
    const envFile = process.env.AI_ENV_FILE || join(homedir(), ".config", "oliymat-ai", "claude-token.env");
    const secrets = existsSync(envFile) ? parseEnvFile(readFileSync(envFile, "utf8")) : {};
    const out = join(this.dir, `${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    const args = ["-m", "aisolver.product", "--text", caption, "--out", out];
    if (imagePath) args.push("--image", imagePath);
    const env = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? homedir(), PYTHONIOENCODING: "utf-8", ...secrets };
    const secretValues = Object.values(secrets).filter((v) => v.length > 8);
    const mask = (t: string) => secretValues.reduce((s, v) => s.split(v).join("***"), t);
    return await new Promise<PipelineResult>((resolveP) => {
      const child = spawn(process.env.AI_PYTHON || "python3", args, { cwd: this.workerDir, env });
      let stderr = "";
      child.stderr.on("data", (d) => {
        const chunk = String(d);
        stderr = (stderr + chunk).slice(-800);
        for (const m of chunk.matchAll(/@@STAGE (\w+)/g)) onStage?.(m[1]);
      });
      const timer = setTimeout(() => child.kill("SIGKILL"), PIPELINE_TIMEOUT_MS);
      child.on("error", (e) => {
        clearTimeout(timer);
        resolveP({ status: "error", error: mask(e.message) });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        try {
          const r = JSON.parse(readFileSync(out, "utf8")) as PipelineResult;
          unlinkSync(out);
          resolveP(r);
        } catch {
          resolveP({ status: "error", error: mask(`pipeline rc=${code} ${stderr}`).slice(0, 300) });
        }
      });
    });
  }

  async downloadFile(fileId: string, dest: string): Promise<void> {
    const token = process.env.BOT_TOKEN!;
    const info = (await (await fetchRetry(`https://api.telegram.org/bot${token}/getFile`, () => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file_id: fileId }),
      signal: AbortSignal.timeout(15_000),
    }))).json()) as { ok: boolean; result?: { file_path?: string; file_size?: number } };
    if (!info.ok || !info.result?.file_path) throw new Error("getfile_failed");
    if ((info.result.file_size ?? 0) > MAX_IMAGE_BYTES) throw new Error("too_big");
    const r = await fetchRetry(`https://api.telegram.org/file/bot${token}/${info.result.file_path}`, () => ({ signal: AbortSignal.timeout(30_000) }));
    if (!r.ok) throw new Error("download_failed");
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_IMAGE_BYTES) throw new Error("too_big");
    writeFileSync(dest, buf, { mode: 0o600 });
  }

  private async tgCall(method: string, body: Record<string, unknown>): Promise<{ ok: boolean; description?: string }> {
    const token = process.env.BOT_TOKEN!;
    const r = await fetchRetry(`https://api.telegram.org/bot${token}/${method}`, () => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    }));
    return (await r.json()) as { ok: boolean; description?: string };
  }

  /**
   * Yechilayotganda foydalanuvchiga bosqich ko'rsatkichi: Bot API `sendMessageDraft` (30 soniyalik vaqtinchalik
   * ko'rinish, bir xil draft_id animatsiyalanadi). Yakuniy xabar yuborilganda yo'qoladi. Xatolar e'tiborsiz.
   */
  startProgress(chatId: number, jobId: string): { set: (stage: string) => void; stop: () => void } {
    const draftId = (parseInt(jobId.replace(/-/g, "").slice(0, 7), 16) || 1) + 1; // 0 bo'lmasin
    let text = ""; // bo'sh = "Thinking…" belgisi
    let stopped = false;
    const push = () => {
      if (!stopped) void this.sendDraft(chatId, draftId, text).catch(() => {});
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

  async sendDraft(chatId: number, draftId: number, text: string): Promise<void> {
    if (!process.env.BOT_TOKEN) return;
    await this.tgCall("sendMessageDraft", { chat_id: chatId, draft_id: draftId, text });
  }

  /** Rich (Markdown + formula); rad etilsa oddiy matn (zaxira). */
  async sendRich(chatId: number, markdown: string, replyTo?: number): Promise<void> {
    const reply = replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {};
    const r = await this.tgCall("sendRichMessage", { chat_id: chatId, rich_message: { markdown }, ...reply });
    if (!r.ok) {
      logger.warn("ai_rich_failed", { description: String(r.description ?? "").slice(0, 120) });
      await this.sendText(chatId, markdown.slice(0, 3900), replyTo);
    }
  }

  /** Oddiy matn: model matni HTML sifatida talqin qilinmasin deb ekranlanadi. */
  async sendText(chatId: number, text: string, replyTo?: number): Promise<void> {
    const reply = replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {};
    await this.tgCall("sendMessage", { chat_id: chatId, text: esc(text), parse_mode: "HTML", ...reply });
  }
}
