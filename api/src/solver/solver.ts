/**
 * Photo-solve pipeline — pure core (REQ-001 / FEAT-001, DEC-009: tg-solver'dan FORK, umumiy emas).
 * triage → solve → verify. LLM provayder interfeys ortida; bu modul faqat tekshiruv va oqim mantig'i.
 * Qoidalar (tg-solver saboqlari): rasm faqat BAYT mazmuni bo'yicha aniqlanadi; model javobi
 * ISHONCHSIZ ma'lumot — shakli tekshiriladi; "faqat javob" (qadamsiz) qabul qilinmaydi (FR1);
 * verify rozi bo'lmasa — `verified:false` halol qaytariladi, "tekshirilgan" deb yolg'on aytilmaydi.
 */
export type ImageMime = "image/jpeg" | "image/png" | "image/webp";
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function detectImage(buf: Buffer): ImageMime | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "image/png";
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  )
    return "image/webp";
  return null;
}

export interface SolveInput {
  image: Buffer;
  mime: ImageMime;
  lang: "uz" | "ru" | "en";
}
export type Triage = { kind: "task" | "check" | "none" };
export interface RawSolution {
  /** false = shart to'liq emas / o'qib bo'lmaydi (model halol aytadi) */
  solvable?: unknown;
  steps?: unknown;
  finalAnswer?: unknown;
  topic?: unknown;
}
export interface SolverProvider {
  triage(i: SolveInput): Promise<Triage>;
  solve(i: SolveInput): Promise<RawSolution>;
  /** Mustaqil (ko'r) tekshiruv: yechim javobi bilan rozimi. */
  verify(i: SolveInput, s: Solution): Promise<{ agrees: boolean }>;
}
export const SOLVER_PROVIDER = Symbol("SOLVER_PROVIDER");

export class SolverUnavailableError extends Error {}
export class SolverFailedError extends Error {}

export interface Solution {
  steps: string[];
  finalAnswer: string;
  topic: string | null;
}

const clean = (s: string, max: number) =>
  // eslint-disable-next-line no-control-regex
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);

/** Model chiqishini tekshiradi; yaroqsiz bo'lsa null. Kamida 2 ta qadam shart (javob-only rad). */
export function normalizeSolution(raw: RawSolution): Solution | null {
  if (!raw || typeof raw !== "object") return null;
  if (!Array.isArray(raw.steps)) return null;
  const steps = raw.steps
    .filter((x): x is string => typeof x === "string")
    .map((x) => clean(x, 2000))
    .filter(Boolean)
    .slice(0, 40);
  if (steps.length < 2) return null;
  if (typeof raw.finalAnswer !== "string") return null;
  const finalAnswer = clean(raw.finalAnswer, 500);
  if (!finalAnswer) return null;
  const topic = typeof raw.topic === "string" && clean(raw.topic, 80) ? clean(raw.topic, 80) : null;
  return { steps, finalAnswer, topic };
}

export type SolveOutcome =
  | { status: "not_a_problem" }
  | { status: "check_unsupported" }
  | { status: "unreadable" }
  | { status: "solved"; solution: Solution; verified: boolean };

export async function runPipeline(p: SolverProvider, input: SolveInput): Promise<SolveOutcome> {
  const t = await p.triage(input);
  if (t.kind === "none") return { status: "not_a_problem" };
  if (t.kind === "check") return { status: "check_unsupported" }; // MVP: faqat yechish
  const raw = await p.solve(input);
  // Model o'zi "shart to'liq emas/o'qilmadi" desa — yechim UYDIRILMAYDI va tekshiruvchiga berilmaydi
  // (benchmark: tekshiruvchi rad javobga ham 'rozi' bo'lgan).
  if (raw && raw.solvable === false) return { status: "unreadable" };
  const sol = normalizeSolution(raw);
  if (!sol) throw new SolverFailedError("Model yaroqli bosqichma-bosqich yechim bermadi");
  let verified = false;
  try {
    verified = (await p.verify(input, sol)).agrees === true;
  } catch {
    verified = false; // tekshiruv ishlamasa — "tasdiqlanmagan" (yolg'on "tasdiqlandi" emas)
  }
  return { status: "solved", solution: sol, verified };
}
