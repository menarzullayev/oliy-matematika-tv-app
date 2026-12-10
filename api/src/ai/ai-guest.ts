import type { GuestRequest } from "@malakapro/bot-core";
import type { PrismaService } from "../prisma/prisma.service";
import { logger } from "../common/logger";
import { profileFields } from "../auth/domain/telegram-profile";
import type { AiQueueService } from "./ai-queue.service";
import type { AiGuard } from "./domain/guard";
import { resolveReplyLang, type ReplyLang } from "./domain/lang";
import { runPreflight } from "./ai-preflight";
import type { ClassifyFn } from "./application/router";
import { BF_TTL_MS, bfKeyboard } from "./domain/batafsil";
import { withWatermark } from "./infrastructure/share"; // [workstream F2]
import { PrismaSetupStore } from "./infrastructure/setup-store";

/**
 * Guest mode (Bot API 10.0): the bot is summoned in a chat it is NOT a member of (Update.guest_message). It answers once
 * with `answerGuestQuery(guest_query_id, result: InlineQueryResult)`. The answer is a SHORT solution plus a url button
 * "Batafsil / Daftar -> botda" (deep link `https://t.me/<bot>?start=g_<jobId>`).
 *
 * Flow: caller -> guard/router/language (same preflight as the private chat) -> quota (charged to the CALLER, 3 free/day)
 * -> normal queue. The slow job cannot be awaited inside a guest query, so we wait up to `waitMs` for the result:
 *   done in time   -> short solution + button (the job's private delivery is skipped, see notifyDone)
 *   not in time    -> "tayyorlanyapti, natijani botda yuboraman" + button; the worker delivers the result privately
 *                     (chatId = caller id) and `/start g_<jobId>` re-delivers the stored solution if that DM was refused
 *   job failed     -> "chiqmadi" + button (the failed job does not count against the quota)
 * Guest queries use no model beyond the normal pipeline and never bypass the guard or the one-active-job rule.
 */

type ByLang = Record<ReplyLang, string>;

export const GUEST_TEXT: Record<
  | "placeholder"
  | "failed"
  | "noTask"
  | "photo"
  | "daily"
  | "unavailable"
  | "openBtn"
  | "moreBtn"
  | "waiting"
  | "notFound",
  ByLang
> = {
  placeholder: {
    uz_latn: "⏳ Tayyorlanyapti, natijani botda yuboraman.",
    uz_cyrl: "⏳ Тайёрланяпти, натижани ботда юбораман.",
    ru: "⏳ Готовится, пришлю результат в боте.",
  },
  failed: {
    uz_latn: "Bu safar yechim chiqmadi. Botda qayta urinib ko'ring.",
    uz_cyrl: "Бу сафар ечим чиқмади. Ботда қайта уриниб кўринг.",
    ru: "В этот раз не получилось. Попробуй ещё раз в боте.",
  },
  noTask: {
    uz_latn: "Masalani matn qilib yozing yoki masalaga javob sifatida meni chaqiring.",
    uz_cyrl: "Масалани матн қилиб ёзинг ёки масалага жавоб сифатида мени чақиринг.",
    ru: "Напишите задачу текстом или позовите меня в ответ на сообщение с задачей.",
  },
  photo: {
    uz_latn: "Rasmli masalani botga yuboring, shu yerda rasm o'qilmaydi.",
    uz_cyrl: "Расмли масалани ботга юборинг, бу ерда расм ўқилмайди.",
    ru: "Задачу с фото пришлите боту: здесь фото не читаются.",
  },
  daily: {
    uz_latn: "Bugungi bepul limit tugadi. Ertaga qayta urinib ko'ring.",
    uz_cyrl: "Бугунги бепул лимит тугади. Эртага қайта уриниб кўринг.",
    ru: "Бесплатный лимит на сегодня закончился. Попробуйте завтра.",
  },
  unavailable: {
    uz_latn: "Xizmat hozir mavjud emas. Keyinroq urinib ko'ring.",
    uz_cyrl: "Хизмат ҳозир мавжуд эмас. Кейинроқ уриниб кўринг.",
    ru: "Сервис сейчас недоступен. Попробуйте позже.",
  },
  openBtn: { uz_latn: "🤖 Botda ochish", uz_cyrl: "🤖 Ботда очиш", ru: "🤖 Открыть в боте" },
  moreBtn: {
    uz_latn: "📚 Batafsil / Daftar → botda",
    uz_cyrl: "📚 Батафсил / Дафтар → ботда",
    ru: "📚 Подробно / Тетрадь → в боте",
  },
  waiting: {
    uz_latn: "⏳ Yechim hali tayyorlanmoqda. Tayyor bo'lgach shu yerga yuboraman.",
    uz_cyrl: "⏳ Ечим ҳали тайёрланмоқда. Тайёр бўлгач шу ерга юбораман.",
    ru: "⏳ Решение ещё готовится. Пришлю сюда, как только будет готово.",
  },
  notFound: {
    uz_latn: "Bu natija topilmadi yoki eskirgan. Masalani qayta yuboring.",
    uz_cyrl: "Бу натижа топилмади ёки эскирган. Масалани қайта юборинг.",
    ru: "Результат не найден или устарел. Пришлите задачу ещё раз.",
  },
};

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * A guest answer is a plain InputTextMessageContent: no rich formulas. Turn the Markdown/LaTeX solution into readable
 * HTML text (formula markers dropped, a few commands unicode-ised) and cut it at a line boundary (<= max chars).
 */
export function guestPlain(md: string, max = 900): string {
  let t = String(md ?? "")
    .replace(/<[^>]*>/g, "") // rich blocks (details/table) are not available in a plain answer
    .replace(/\\(?:d|t)?frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^{}]*)\}/g, "√($1)")
    .replace(/\\cdot|\\times/g, "·")
    .replace(/\\pm(?![A-Za-z])/g, "±")
    .replace(/\\(?:le|leq)\b/g, "≤")
    .replace(/\\(?:ge|geq)\b/g, "≥")
    .replace(/\\(?:left|right|,|;|!|quad|qquad)/g, "")
    .replace(/\\([A-Za-z]+)/g, "$1")
    .replace(/\$\$/g, "")
    .replace(/\$/g, "")
    .replace(/[{}]/g, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*#+\s*/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (t.length > max) {
    const cut = t.slice(0, max);
    const nl = cut.lastIndexOf("\n");
    t = (nl > max * 0.5 ? cut.slice(0, nl) : cut).trimEnd() + " …";
  }
  return escHtml(t)
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/\*\*/g, "");
}

export type GuestOutcome =
  { kind: "done"; text: string } | { kind: "failed" } | { kind: "timeout" };

export interface GuestDeps {
  prisma: PrismaService;
  queue: AiQueueService;
  guard: AiGuard;
  classifier: () => ClassifyFn | null;
  /** Bot API call (answerGuestQuery, sendMessage ...). Never throws is NOT assumed: errors are caught here. */
  tg: (
    method: string,
    body: Record<string, unknown>,
  ) => Promise<{ ok: boolean; description?: string }>;
  botUsername: () => string;
  /** How long a guest query waits for the job (the exact Bot API limit is not documented: keep it short). */
  waitMs?: number;
  pollMs?: number;
}

export function guestWaitFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.AI_GUEST_WAIT_SEC);
  return Number.isFinite(n) && n >= 1 && n <= 60 ? Math.round(n * 1000) : 12_000;
}

export class AiGuest {
  private readonly waiters = new Map<string, (text: string) => void>();
  private readonly pending = new Set<Promise<void>>();
  private readonly waitMs: number;
  private readonly pollMs: number;

  constructor(private readonly d: GuestDeps) {
    this.waitMs = d.waitMs ?? guestWaitFromEnv();
    this.pollMs = d.pollMs ?? 1000;
  }

  /** Resolves when every background answer has been sent (tests; graceful shutdown). */
  async idle(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  link(jobId?: string): string {
    const u = this.d.botUsername();
    if (!u) return "";
    return `https://t.me/${u}${jobId ? `?start=g_${jobId}` : ""}`;
  }

  /** Called by the worker when a guest job is solved. true => a guest query is still waiting and answers inline. */
  notifyDone(jobId: string, text: string): boolean {
    const w = this.waiters.get(jobId);
    if (!w) return false;
    w(text);
    return true;
  }

  /** Quick part (guard, quota, enqueue); the slow wait runs in the background. */
  async handle(req: GuestRequest): Promise<void> {
    const { prisma, queue } = this.d;
    const caller = req.caller;
    const user = await prisma.user.upsert({
      where: { telegramId: String(caller.id) },
      create: { telegramId: String(caller.id), ...profileFields(caller), language: "uz" },
      update: {},
    });
    const lang = resolveReplyLang(user.replyLang, user.tgLanguage ?? caller.language_code);
    const say = async (text: string, jobId?: string): Promise<void> => {
      await this.answer(req.queryId, text, lang, jobId, "openBtn");
    };
    if (user.isBlocked) return say(GUEST_TEXT.unavailable[lang]);
    if (!req.text.trim())
      return say(req.hasPhoto ? GUEST_TEXT.photo[lang] : GUEST_TEXT.noTask[lang]);

    const pre = await runPreflight(
      {
        prisma,
        setup: new PrismaSetupStore(prisma),
        guard: this.d.guard,
        classifier: this.d.classifier(),
        modelAllowed: (await queue.config()).enabled,
      },
      user,
      { kind: "text", caption: req.text },
    );
    if (pre.done) {
      if (pre.reply) await say(escHtml(pre.reply));
      return; // "" = guard says stay silent
    }
    const q = await queue.enqueue(user.id, "image_solve", {
      kind: "text",
      chatId: caller.id, // private chat id == user id: a late result is delivered privately
      caption: req.text.slice(0, 4000),
      intent: pre.intent,
      router: pre.source,
      guest: true,
    });
    if (!q.ok)
      return say(
        q.reason === "daily_limit" ? GUEST_TEXT.daily[lang] : GUEST_TEXT.unavailable[lang],
      );

    const run = this.finish(req.queryId, q.jobId, lang).catch((e) =>
      logger.warn("ai_guest_failed", { message: String(e?.message ?? e).slice(0, 160) }),
    );
    this.pending.add(run);
    void run.finally(() => this.pending.delete(run));
  }

  private waitFor(jobId: string): Promise<GuestOutcome> {
    return new Promise((resolve) => {
      let timer: NodeJS.Timeout | undefined;
      let poll: NodeJS.Timeout | undefined;
      const end = (o: GuestOutcome) => {
        clearTimeout(timer);
        clearInterval(poll);
        this.waiters.delete(jobId); // synchronous: after this notifyDone() is false and the worker delivers privately
        resolve(o);
      };
      this.waiters.set(jobId, (text) => end({ kind: "done", text }));
      timer = setTimeout(() => end({ kind: "timeout" }), this.waitMs);
      poll = setInterval(() => {
        void this.d.prisma.aiJob
          .findUnique({ where: { id: jobId }, select: { status: true } })
          .then((j) => {
            if (j?.status === "failed") end({ kind: "failed" });
          })
          .catch(() => {});
      }, this.pollMs);
    });
  }

  private async finish(queryId: string, jobId: string, lang: ReplyLang): Promise<void> {
    const o = await this.waitFor(jobId);
    if (o.kind === "done") {
      const ok = await this.answer(
        queryId,
        withWatermark(guestPlain(o.text), this.d.botUsername()),
        lang,
        jobId,
        "moreBtn",
      ); // [workstream F2] shared copy carries the watermark
      if (!ok) {
        // the query expired before we answered: the solution must not be lost, try the private chat
        const job = await this.d.prisma.aiJob
          .findUnique({ where: { id: jobId }, include: { user: { select: { telegramId: true } } } })
          .catch(() => null);
        if (job)
          await this.d
            .tg("sendRichMessage", {
              chat_id: Number(job.user.telegramId),
              rich_message: { markdown: o.text },
              reply_markup: bfKeyboard(jobId),
            })
            .catch(() => {});
      }
    } else if (o.kind === "failed")
      await this.answer(queryId, GUEST_TEXT.failed[lang], lang, jobId, "openBtn");
    else await this.answer(queryId, GUEST_TEXT.placeholder[lang], lang, jobId, "openBtn");
  }

  /** answerGuestQuery with one InlineQueryResultArticle (+ url button when the bot username is known). */
  async answer(
    queryId: string,
    html: string,
    lang: ReplyLang,
    jobId?: string,
    btn: "openBtn" | "moreBtn" = "openBtn",
  ): Promise<boolean> {
    const url = this.link(jobId);
    const result: Record<string, unknown> = {
      type: "article",
      id: "g",
      title: "Oliy Matematika TV",
      input_message_content: { message_text: html.slice(0, 3800), parse_mode: "HTML" },
      ...(url
        ? { reply_markup: { inline_keyboard: [[{ text: GUEST_TEXT[btn][lang], url }]] } }
        : {}),
    };
    try {
      const r = await this.d.tg("answerGuestQuery", { guest_query_id: queryId, result });
      if (!r.ok)
        logger.warn("ai_guest_answer_failed", {
          description: String(r.description ?? "").slice(0, 120),
        });
      return !!r.ok;
    } catch (e) {
      logger.warn("ai_guest_answer_error", {
        message: String((e as Error)?.message ?? e).slice(0, 120),
      });
      return false;
    }
  }

  /** `/start g_<jobId>`: deliver (or explain) the private result of a guest query. true => handled. */
  async openResult(
    from: { id: number; language_code?: string },
    chatId: number,
    jobId: string,
    now = Date.now(),
  ): Promise<boolean> {
    const { prisma, tg } = this.d;
    const user = await prisma.user.findUnique({ where: { telegramId: String(from.id) } });
    const job = user
      ? await prisma.aiJob.findFirst({ where: { id: jobId, userId: user.id } })
      : null;
    let meta: Record<string, any> = {};
    try {
      meta = job?.meta ? JSON.parse(job.meta) : {};
    } catch {}
    if (!user || !job || !meta.guest) return false; // foreign/unknown id: normal welcome, nothing leaks
    const lang = resolveReplyLang(user.replyLang, user.tgLanguage ?? from.language_code);
    const text = (t: string) => tg("sendMessage", { chat_id: chatId, text: t });
    if (job.status === "queued" || job.status === "running") {
      await text(GUEST_TEXT.waiting[lang]);
      return true;
    }
    if (job.status !== "done" || !meta.solution || now - job.createdAt.getTime() > BF_TTL_MS) {
      await text(job.status === "failed" ? GUEST_TEXT.failed[lang] : GUEST_TEXT.notFound[lang]);
      return true;
    }
    const r = await tg("sendRichMessage", {
      chat_id: chatId,
      rich_message: { markdown: String(meta.solution) },
      reply_markup: bfKeyboard(job.id),
    });
    if (!r.ok)
      await tg("sendMessage", {
        chat_id: chatId,
        text: guestPlain(String(meta.solution), 3500),
        parse_mode: "HTML",
        reply_markup: bfKeyboard(job.id),
      });
    return true;
  }
}
