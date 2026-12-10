/**
 * [workstream E] Intent dispatch helpers: Haiku router adapter, explain / create job runners and the
 * deterministic safety nets around them (defence in depth: the Python modules already enforce the same rules,
 * but the service never trusts a file or a message it is about to send to a user).
 *
 * Everything here is I/O-light and takes its collaborators through `IntentHost`, so tests drive it with fakes
 * (no model, no network, no Telegram).
 */
import { existsSync, lstatSync, readdirSync, rmSync, rmdirSync, unlinkSync } from "node:fs";
import { basename, extname, join, resolve, sep } from "node:path";
import type { ClassifyFn } from "./ai-router";
import { CREATE_MAX_PAGES } from "./domain/quota";
import type { ReplyLang } from "./domain/lang";

// ───────────── Haiku router adapter ─────────────

export type ExecFn = (args: string[], timeoutMs?: number) => Promise<any>;

export const ROUTER_PROCESS_TIMEOUT_MS = 30_000;

/**
 * ClassifyFn backed by `python -m aisolver.product --route` (Haiku, Sonnet on doubt). Any failure (error status,
 * garbage, thrown) yields null so `routeMessage` falls back to the deterministic heuristic.
 * `--text=` (one token) keeps a message that starts with "-" from being parsed as an option.
 */
export function makePythonClassifier(exec: ExecFn): ClassifyFn {
  return async ({ text }) => {
    let r: any;
    try {
      r = await exec(
        ["-m", "aisolver.product", "--route", `--text=${String(text ?? "").slice(0, 2000)}`],
        ROUTER_PROCESS_TIMEOUT_MS,
      );
    } catch {
      return null;
    }
    if (!r || r.status !== "route" || typeof r.intent !== "string") return null;
    return { intent: r.intent, confidence: r.confidence, costUsd: r.cost_usd, model: r.model };
  };
}

// ───────────── deterministic safety nets ─────────────

/** Personal dose / personal medical question (mirror of explain.DOSE_RE): redirected before any job or model call. */
const DOSE_RE =
  /(necha\s*(mg|mkg|tabletka|dona|ml)|qancha\s*(mg|mkg|tabletka|ichay|ichsam)|dozasi?\s*(qancha|necha)|(mg|tabletka|dori)\w*\s*(ichsam|ichay|ichishim)|сколько\s*(мг|таблет|капел|мл)|дозировк\w*\s*(для|мне|ребен)|какую\s*дозу|how\s*(many|much)\s*(mg|pills|tablets|ml)|what\s*dose\s*(should|do)\s*i|dosage\s*for\s*(me|my))/i;
export const isPersonalDose = (text: string): boolean =>
  DOSE_RE.test(
    String(text ?? "")
      .normalize("NFKC")
      .replace(/[ʻʼ’‘`´]/g, "'"),
  );

export const DOSE_REDIRECT: Record<ReplyLang, string> = {
  uz_latn:
    "Bu shaxsiy tibbiy savol: dori dozasi yoki davolashni faqat shifokor yoki dorixonadagi mutaxassis aytishi mumkin. Iltimos, unga murojaat qiling. Men dorining umumiy ishlash tamoyilini tushuntirib bera olaman.",
  uz_cyrl:
    "Бу шахсий тиббий савол: дори дозаси ёки даволашни фақат шифокор ёки дорихонадаги мутахассис айтиши мумкин. Илтимос, унга мурожаат қилинг. Мен дорининг умумий ишлаш тамойилини тушунтириб бера оламан.",
  ru: "Это личный медицинский вопрос: дозу лекарства или лечение может назначить только врач или фармацевт. Пожалуйста, обратитесь к специалисту. Могу объяснить общий принцип действия лекарства.",
};

export const MAX_QUOTE_WORDS = 15;
const QUOTE_RE = /(«[^»]+»|“[^”]+”|"[^"\n]+")/g;
/** Copyright guard: a quotation longer than 15 words is cut to 15 words. Returns [text, trimmedCount]. */
export function trimQuotes(text: string): [string, number] {
  let n = 0;
  const out = text.replace(QUOTE_RE, (q) => {
    const open = q[0];
    const close = q[q.length - 1];
    const words = q.slice(1, -1).split(/\s+/).filter(Boolean);
    if (words.length <= MAX_QUOTE_WORDS) return q;
    n++;
    return `${open}${words.slice(0, MAX_QUOTE_WORDS).join(" ")}…${close}`;
  });
  return [out, n];
}

/** Thesis-like work (mirror of create._KIND_RX restricted kinds): only ever a study draft. */
const RESTRICTED_RX =
  /diplom|bitiruv\s*(malakaviy)?|\bbmi\b|magistr|dissertats|дипломн|диссертац|выпускн|thesis|dissertation|kurs\s*ish|kursovoy|курсов|coursework|term\s*paper|maqola|мақола|статья|научн\w*\s*стат|research\s*paper|journal\s*article|\barticle\b/i;
export const RESTRICTED_KINDS: readonly string[] = ["diplom", "kurs_ishi", "maqola"];
export const RESTRICTED_MAX_PAGES = 5;
export const isRestrictedRequest = (text: string): boolean =>
  RESTRICTED_RX.test(String(text ?? ""));

/** "8 bet", "10 sahifa", "12 стр", "15 slayd" -> pages (clamped 1..20); no number -> 5. */
export function parsePages(text: string, fallback = 5): number {
  const m = String(text ?? "").match(
    /(\d{1,4})\s*[-–]?\s*(bet\w*|sahifa\w*|varaq\w*|slayd\w*|slide\w*|page\w*|стр\w*|страниц\w*|слайд\w*|бет\w*)/i,
  );
  return clampPages(m ? Number(m[1]) : fallback);
}
export function clampPages(n: unknown): number {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v < 1) return Math.min(5, CREATE_MAX_PAGES);
  return Math.min(v, CREATE_MAX_PAGES);
}

export interface CreateResult {
  status: "ok" | "need_input" | "error";
  kind?: string;
  restricted?: boolean;
  files?: string[];
  pages?: number;
  title?: string;
  message?: string;
  error?: string;
  create_cost?: number;
  cost_usd?: number;
}

export type CreateCheck = { ok: true; path: string } | { ok: false; reason: string };

/**
 * The service sends a document ONLY when this passes: the file lies inside the job's output dir, is a real
 * docx/pptx, a thesis-like request produced a marked study draft (restricted kind, restricted=true, <= 5 pages),
 * and nothing exceeds 20 pages.
 */
export function checkCreateResult(request: string, res: CreateResult, outDir: string): CreateCheck {
  if (res.status !== "ok") return { ok: false, reason: "not_ok" };
  const file = Array.isArray(res.files) ? res.files[0] : undefined;
  if (typeof file !== "string" || !file) return { ok: false, reason: "no_file" };
  const root = resolve(outDir) + sep;
  const abs = resolve(file);
  if (!abs.startsWith(root)) return { ok: false, reason: "path_outside" };
  const ext = extname(abs).toLowerCase();
  if (ext !== ".docx" && ext !== ".pptx") return { ok: false, reason: "bad_type" };
  if (!existsSync(abs)) return { ok: false, reason: "file_missing" };
  const restricted = isRestrictedRequest(request) || RESTRICTED_KINDS.includes(String(res.kind));
  if (restricted) {
    if (res.restricted !== true || !RESTRICTED_KINDS.includes(String(res.kind)) || ext !== ".docx")
      return { ok: false, reason: "not_draft" };
    if (typeof res.pages === "number" && res.pages > RESTRICTED_MAX_PAGES + 1)
      return { ok: false, reason: "draft_too_long" };
  }
  if (typeof res.pages === "number" && res.pages > CREATE_MAX_PAGES)
    return { ok: false, reason: "too_long" };
  return { ok: true, path: abs };
}

export const CREATE_REFUSED: Record<ReplyLang, string> = {
  uz_latn:
    "Diplom, kurs ishi va maqolani tayyor ish qilib yozib bermayman, faqat o'quv qoralama (reja va bo'limlar) tayyorlayman. Bu safar hujjat chiqmadi, bepul urinishing qaytarildi. Qayta yuboring.",
  uz_cyrl:
    "Диплом, курс иши ва мақолани тайёр иш қилиб ёзиб бермайман, фақат ўқув қоралама (режа ва бўлимлар) тайёрлайман. Бу сафар ҳужжат чиқмади, бепул уринишинг қайтарилди. Қайта юбор.",
  ru: "Диплом, курсовую и статью как готовую работу я не пишу, только учебный черновик (план и разделы). В этот раз документ не вышел, попытка возвращена. Отправь запрос ещё раз.",
};

// ───────────── docs retention ─────────────

/** Removes created documents older than ttlMs (files only, never follows symlinks); empty job dirs go too. Returns files removed. */
export function cleanOldDocs(docsDir: string, ttlMs: number, now = Date.now()): number {
  if (!existsSync(docsDir)) return 0;
  let removed = 0;
  for (const entry of readdirSync(docsDir)) {
    const sub = join(docsDir, entry);
    let st;
    try {
      st = lstatSync(sub);
    } catch {
      continue;
    }
    if (st.isSymbolicLink()) continue;
    if (st.isFile()) {
      if (now - st.mtimeMs > ttlMs) {
        unlinkSync(sub);
        removed++;
      }
      continue;
    }
    if (!st.isDirectory()) continue;
    for (const f of readdirSync(sub)) {
      const p = join(sub, f);
      try {
        const fs = lstatSync(p);
        if (fs.isFile() && now - fs.mtimeMs > ttlMs) {
          unlinkSync(p);
          removed++;
        }
      } catch {}
    }
    try {
      if (readdirSync(sub).length === 0) rmdirSync(sub);
    } catch {}
  }
  return removed;
}

// ───────────── job runners ─────────────

export interface ExplainResult {
  status: "ok" | "redirect" | "need_input" | "error";
  message?: string;
  risk?: string;
  domain?: string;
  verified?: boolean;
  reason?: string;
  claims?: string[];
  error?: string;
  cost_usd?: number;
  provider?: string;
}

export interface IntentJob {
  id: string;
  meta: Record<string, any>;
}

/** What the runners need from AiSolveService (swapped for fakes in tests). */
export interface IntentHost {
  readonly dir: string;
  queue: {
    complete(jobId: string, cost: number, extra?: Record<string, unknown>): Promise<void>;
    fail(jobId: string, error: string, cost?: number): Promise<void>;
  };
  runExplain(text: string, onStage?: (s: string) => void): Promise<ExplainResult>;
  runCreate(
    text: string,
    o: { pages: number; outDir: string },
    onStage?: (s: string) => void,
  ): Promise<CreateResult>;
  sendText(chatId: number, text: string, replyTo?: number): Promise<void>;
  sendRich(chatId: number, markdown: string, replyTo?: number): Promise<unknown>; // [workstream F2] resolves to the sent message id
  sendDocument(chatId: number, path: string, caption: string, replyTo?: number): Promise<void>;
  startProgress(chatId: number, jobId: string): { set: (stage: string) => void; stop: () => void };
}

const FAILED =
  "Kechirasiz, bu safar javob chiqmadi. Bepul urinishingiz qaytarildi, qayta yuboring.";
const langOf = (job: IntentJob): ReplyLang =>
  job.meta.lang === "uz_cyrl" || job.meta.lang === "ru" ? job.meta.lang : "uz_latn";
const costOf = (r: { cost_usd?: number }): number =>
  typeof r.cost_usd === "number" && Number.isFinite(r.cost_usd) && r.cost_usd > 0 ? r.cost_usd : 0;

export const docsDirOf = (dir: string): string => join(dir, "docs");

export async function runExplainJob(host: IntentHost, job: IntentJob): Promise<void> {
  const chatId = Number(job.meta.chatId);
  const replyTo = Number(job.meta.messageId) || undefined;
  const text = String(job.meta.caption ?? "");
  // deterministic redirect first: a personal dose question never reaches the model, even if routing missed it
  if (isPersonalDose(text)) {
    await host.queue.fail(job.id, "redirect:personal_dose", 0);
    await host.sendText(chatId, DOSE_REDIRECT[langOf(job)], replyTo);
    return;
  }
  const prog = host.startProgress(chatId, job.id);
  let res: ExplainResult;
  try {
    res = await host.runExplain(text, (s) => prog.set(s));
  } finally {
    prog.stop();
  }
  const cost = costOf(res);
  if (res.status === "error") {
    await host.queue.fail(job.id, String(res.error ?? "explain_error"), cost);
    await host.sendText(chatId, FAILED, replyTo);
    return;
  }
  const message = String(res.message ?? "").trim();
  if (res.status !== "ok" || !message) {
    // redirect / need_input: a helpful note, but it is not a delivered explanation: the attempt is refunded
    await host.queue.fail(job.id, `${res.status}:${res.reason ?? ""}`.slice(0, 100), cost);
    await host.sendText(chatId, message || FAILED, replyTo);
    return;
  }
  const [safe, trimmed] = trimQuotes(message);
  await host.sendRich(chatId, safe, replyTo);
  await host.queue.complete(job.id, cost, {
    provider: res.provider,
    risk: res.risk,
    domain: res.domain,
    verified: res.verified !== false,
    claims: (res.claims ?? []).length,
    quotesTrimmed: trimmed,
  });
}

export async function runCreateJob(host: IntentHost, job: IntentJob): Promise<void> {
  const chatId = Number(job.meta.chatId);
  const replyTo = Number(job.meta.messageId) || undefined;
  const text = String(job.meta.caption ?? "");
  const outDir = join(docsDirOf(host.dir), job.id);
  const prog = host.startProgress(chatId, job.id);
  let res: CreateResult;
  try {
    res = await host.runCreate(text, { pages: parsePages(text), outDir }, (s) => prog.set(s));
  } finally {
    prog.stop();
  }
  const cost = costOf({ cost_usd: res.create_cost ?? res.cost_usd });
  if (res.status === "error") {
    await host.queue.fail(job.id, String(res.error ?? "create_error"), cost);
    await host.sendText(chatId, FAILED, replyTo);
    return;
  }
  if (res.status === "need_input") {
    await host.queue.fail(job.id, "need_input", cost);
    await host.sendText(chatId, String(res.message ?? FAILED), replyTo);
    return;
  }
  const check = checkCreateResult(text, res, outDir);
  if (!check.ok) {
    // never send a file that failed the checks; remove whatever the pipeline wrote for this job
    try {
      rmSync(outDir, { recursive: true, force: true });
    } catch {}
    await host.queue.fail(job.id, `create_refused:${check.reason}`, cost);
    await host.sendText(chatId, CREATE_REFUSED[langOf(job)], replyTo);
    return;
  }
  const caption = (
    res.restricted ? String(res.message ?? "") : `📄 ${String(res.title ?? "Hujjat").slice(0, 100)}`
  ).slice(0, 1000);
  try {
    await host.sendDocument(chatId, check.path, caption, replyTo);
  } catch (e) {
    await host.queue.fail(job.id, "send_failed", cost);
    await host.sendText(chatId, FAILED, replyTo).catch(() => {});
    return;
  }
  // the file stays on disk (cleanOldDocs removes it after AI_DOCS_TTL_DAYS)
  await host.queue.complete(job.id, cost, {
    create_cost: cost,
    kind: res.kind,
    restricted: res.restricted === true,
    pages: res.pages,
    file: basename(check.path),
  });
}
