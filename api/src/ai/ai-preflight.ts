import type { PrismaService } from "../prisma/prisma.service";
import type { SetupStore } from "./application/setup-store";
import { logger } from "../common/logger";
import { AiGuard } from "./domain/guard";
import { detectReplyLang, resolveReplyLang, type ReplyLang } from "./domain/lang";
import { guardReply, nonTaskReply } from "./domain/replies";
import { isTaskIntent, routeMessage, type ClassifyFn, type Intent } from "./application/router";

/** Everything that runs BEFORE the quota check: guard, reply language, intent routing. */
export interface PreflightDeps {
  prisma: PrismaService;
  /** Reply language and active-job reads and writes (the caller builds it from its database client). */
  setup: SetupStore;
  guard: AiGuard;
  classifier: ClassifyFn | null;
  /** Model calls (router) are allowed only while the AI service is enabled (fail-closed). */
  modelAllowed: boolean;
  now?: number;
}

export interface PreflightUser {
  id: string;
  replyLang: string | null;
  tgLanguage: string | null;
}

export interface PreflightRequest {
  kind: "photo" | "text";
  caption: string;
  fileSize?: number;
}

export type PreflightResult =
  | { done: true; reply: string } // reply "" = stay silent
  | {
      done: false;
      intent: Intent;
      source: "model" | "heuristic";
      lang: ReplyLang;
      costUsd: number;
    }; // [workstream E] costUsd: router cost of a task message

export async function runPreflight(
  deps: PreflightDeps,
  user: PreflightUser,
  req: PreflightRequest,
): Promise<PreflightResult> {
  const now = deps.now ?? Date.now();
  const { prisma, setup } = deps;

  // 1) reply language: detected once from the first message that carries evidence, then stored
  let lang = resolveReplyLang(user.replyLang, user.tgLanguage);
  if (!user.replyLang) {
    const detected = detectReplyLang(req.caption);
    if (detected) {
      lang = detected;
      await setup.setReplyLang(user.id, detected).catch(() => {});
    }
  }

  // 2) abuse guard: no model call, no quota, no job when blocked
  const activeJobs = await setup.activeJobCount(user.id);
  const verdict = deps.guard.check(user.id, {
    now,
    activeJobs,
    imageBytes: req.kind === "photo" ? req.fileSize : undefined,
  });
  if (!verdict.allow) {
    logger.info("ai_guard_blocked", { reason: verdict.reason, notify: verdict.notify });
    return {
      done: true,
      reply: verdict.notify
        ? guardReply(verdict.reason, lang, { retryAfterSec: verdict.retryAfterSec })
        : "",
    };
  }

  // 3) intent routing (photos are always problems; text goes through the router)
  const route = await routeMessage(
    { text: req.caption, hasImage: req.kind === "photo" },
    deps.modelAllowed ? deps.classifier : null,
    {
      onError: (e) =>
        logger.warn("ai_router_failed", {
          message: String((e as Error)?.message ?? e).slice(0, 120),
        }),
    },
  );
  if (isTaskIntent(route.intent))
    return {
      done: false,
      intent: route.intent,
      source: route.source,
      lang,
      costUsd: route.costUsd,
    };

  // non-task: friendly reply, NO quota. Recorded as a "failed" router row (not counted in the daily quota,
  // but its model cost lands in the monthly budget).
  await prisma.aiJob
    .create({
      data: {
        userId: user.id,
        kind: "router",
        status: "failed",
        error: `non_task:${route.intent}`,
        costUsd: route.costUsd,
        finishedAt: new Date(now),
        meta: JSON.stringify({ intent: route.intent, source: route.source, lang }),
      },
    })
    .catch(() => {});
  return {
    done: true,
    reply: nonTaskReply(route.intent as "chat" | "unclear" | "off_topic", lang, route.chatKind),
  };
}
