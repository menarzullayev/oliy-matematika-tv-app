/** Library problem rules (REQ-006 / FEAT-006). Pure: no framework, database or Prisma imports. */
import { cleanText } from "../../shared/domain/moderation";

export const SUGGEST_FIELDS = ["topic", "statement", "steps", "finalAnswer"] as const;
export const DAY_MS = 86_400_000;
export const DAILY_SUGGEST_LIMIT = 10;

export interface Cleaned {
  topic: string;
  statement: string;
  steps: string[];
  finalAnswer: string;
}

export function validateProblem(
  b: Partial<Record<(typeof SUGGEST_FIELDS)[number], unknown>>,
): Cleaned | string {
  if (
    typeof b.topic !== "string" ||
    typeof b.statement !== "string" ||
    typeof b.finalAnswer !== "string"
  )
    return "topic, statement, finalAnswer: matn kerak";
  const topic = cleanText(b.topic).replace(/\n/g, " ");
  const statement = cleanText(b.statement);
  const finalAnswer = cleanText(b.finalAnswer);
  if (topic.length < 2 || topic.length > 60) return "topic: 2..60 belgi";
  if (statement.length < 10 || statement.length > 2000) return "statement: 10..2000 belgi";
  if (finalAnswer.length < 1 || finalAnswer.length > 500) return "finalAnswer: 1..500 belgi";
  if (!Array.isArray(b.steps) || !b.steps.every((s) => typeof s === "string"))
    return "steps: matn massivi";
  const steps = b.steps.map((s) => cleanText(s).slice(0, 2000)).filter(Boolean);
  if (steps.length < 2 || steps.length > 40)
    return "steps: 2..40 qadam (faqat javob qabul qilinmaydi)";
  return { topic, statement, steps, finalAnswer };
}

/** Prisma `contains` already escapes LIKE wildcards (verified by e2e); here: clean + length cap only. */
export function likeSafe(q: string): string {
  return cleanText(q).slice(0, 80);
}
