/** Ko'p masalali rasm: tanlov muddati (15 daqiqa). */
export const CHOICE_TTL_MS = 15 * 60_000;

/** Persistence of the photo choice flow ("which problem?"). Prisma adapter: infrastructure/solve-choice-store.ts. */
export interface SolveChoiceStore {
  userIdByTelegram(telegramId: string): Promise<string | null>;
  /** The job only while it is awaiting a choice and belongs to the user. */
  awaitingJobOf(jobId: string, userId: string): Promise<{ id: string; meta: string | null } | null>;
  markAwaiting(jobId: string, costUsd: number, meta: string): Promise<void>;
  /** Fails an awaiting job as cancelled; returns how many rows changed. */
  cancelAwaiting(jobId: string): Promise<number>;
  /** Queues an awaiting job with the chosen problem in its meta; returns how many rows changed. */
  selectAwaiting(jobId: string, meta: string): Promise<number>;
  /** Awaiting jobs created before `cutoff`, at most `take`. */
  awaitingBefore(cutoff: Date, take: number): Promise<{ id: string }[]>;
  /** Fails one awaiting job as choice_timeout; returns how many rows changed. */
  failAwaitingTimeout(jobId: string, now: Date): Promise<number>;
}

export interface ChoiceReply {
  toast?: string;
  edit?: string;
  /** Set only when a cancel actually changed the job: the caller removes the stored picture. */
  cancelledJobId?: string;
}

/** Tanlov tugmasi: faqat ishning egasi, faqat "awaiting" holatda; ikki marta bosish bir marta ishlaydi. */
export async function handleChoice(
  store: SolveChoiceStore,
  telegramId: number,
  jobId: string,
  pick: string,
): Promise<ChoiceReply> {
  const userId = await store.userIdByTelegram(String(telegramId));
  const job = userId ? await store.awaitingJobOf(jobId, userId) : null;
  if (!job) return { toast: "Bu tanlov muddati o'tgan yoki allaqachon bajarilgan" };
  let meta: Record<string, any> = {};
  try {
    meta = job.meta ? JSON.parse(job.meta) : {};
  } catch {}
  if (pick === "cancel") {
    const r = await store.cancelAwaiting(job.id);
    return {
      toast: "Bekor qilindi",
      edit: "❌ Bekor qilindi. Bepul urinishingiz qaytarildi.",
      ...(r === 1 ? { cancelledJobId: job.id } : {}),
    };
  }
  const problems: { n: string; title: string }[] = meta.problems ?? [];
  const picked = pick === "all" ? null : problems[Number(pick)];
  if (pick !== "all" && !picked) return { toast: "Noma'lum tanlov" };
  meta.selection = picked ? picked.n : "all";
  const r = await store.selectAwaiting(job.id, JSON.stringify(meta));
  if (r !== 1) return { toast: "Allaqachon tanlangan" };
  const what = picked ? `<b>${picked.n}</b>-masala` : "hamma masalalar";
  return { toast: "Qabul qilindi", edit: `✅ Tanlandi: ${what}. Yechilmoqda…` };
}

/** Fails choices older than the TTL; returns the ids that were failed by this call. */
export async function expireChoices(store: SolveChoiceStore, now: Date): Promise<string[]> {
  const old = await store.awaitingBefore(new Date(now.getTime() - CHOICE_TTL_MS), 20);
  const expired: string[] = [];
  for (const j of old) {
    if ((await store.failAwaitingTimeout(j.id, now)) === 1) expired.push(j.id);
  }
  return expired;
}

/** The "which problem?" message: one button per problem, then all and cancel. */
export function choiceMessage(
  chatId: number,
  jobId: string,
  problems: { n: string; title: string }[],
  replyTo?: number,
): Record<string, unknown> {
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
  return {
    chat_id: chatId,
    text: `🖼 Rasmda <b>${problems.length}</b> ta masala topdim. Qaysi birini yechay?`,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: keyboard },
    ...reply,
  };
}
