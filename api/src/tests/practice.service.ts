import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

/**
 * [T12/T11/T15] Mashq rejimlari servisi:
 *  - Xatolar banki (oxirgi javobi XATO bo'lgan savollar, AnswerLog'dan derived — yangi jadval yo'q)
 *  - Takrorlash navbati (ReviewItem, spaced repetition)
 *  - Sessiya yig'ishda topic bo'yicha interleaving [T15]
 * Bu urinishlar (kind: mistakes/review) reyting/statistikaga KIRMAYDI.
 */

function tr<T extends { lang: string }>(arr: T[], lang: string): T | undefined {
  return arr.find((x) => x.lang === lang) ?? arr.find((x) => x.lang === "uz") ?? arr[0];
}

/** [T15] Interleaving: savollarni topic bo'yicha round-robin aralashtirish. */
function interleaveByTopic<T extends { topicId: string | null }>(items: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const k = it.topicId ?? "_";
    const g = groups.get(k) ?? [];
    g.push(it);
    groups.set(k, g);
  }
  if (groups.size <= 1) return items;
  const buckets = [...groups.values()];
  const out: T[] = [];
  for (let i = 0; out.length < items.length; i++) {
    for (const b of buckets) if (b[i]) out.push(b[i]);
  }
  return out;
}

const FREE_MISTAKES_LIMIT = 20;
const SESSION_CAP = 20;

@Injectable()
export class PracticeService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Foydalanuvchining "oxirgi javobi xato" savollari (eng so'nggisi birinchi).
   * [K2] FAQAT YAKUNLANGAN urinishlardan: aks holda davom etayotgan imtihon
   * (ayniqsa CBT) savollari bankka tushib, to'g'ri javob kaliti mashq orqali
   * imtihon paytida sizib chiqardi.
   */
  private async wrongQuestionIds(userId: string): Promise<{ questionId: string; lastAt: Date }[]> {
    const logs = await this.prisma.answerLog.findMany({
      where: { attempt: { userId, status: "completed" } },
      orderBy: { answeredAt: "asc" },
      select: { questionId: true, isCorrect: true, answeredAt: true },
    });
    const last = new Map<string, { isCorrect: boolean; answeredAt: Date }>();
    for (const l of logs)
      last.set(l.questionId, { isCorrect: l.isCorrect, answeredAt: l.answeredAt });
    return [...last.entries()]
      .filter(([, v]) => !v.isCorrect)
      .map(([questionId, v]) => ({ questionId, lastAt: v.answeredAt }))
      .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
  }

  private async isPremium(userId: string): Promise<boolean> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isPremium: true, role: true },
    });
    return u?.role === "admin" || u?.role === "superadmin" || u?.isPremium === true;
  }

  /** Savollarni runner formatida yuklash (is_correct YO'Q — adolat). */
  private async loadQuestions(ids: string[], lang: string) {
    if (!ids.length) return [];
    const qs = await this.prisma.question.findMany({
      where: { id: { in: ids }, isDeleted: false, isActive: true },
      include: {
        translations: true,
        topic: { include: { translations: true } },
        options: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
    const orderOf = new Map(ids.map((id, ix) => [id, ix]));
    qs.sort((a, b) => (orderOf.get(a.id) ?? 0) - (orderOf.get(b.id) ?? 0));
    return qs.map((q, ix) => ({
      id: q.id,
      content: tr(q.translations, lang)?.content ?? "",
      points: q.points,
      order: ix + 1,
      type: q.type,
      topicId: q.topicId,
      topicName: q.topic ? (tr(q.topic.translations, lang)?.name ?? null) : null,
      options: q.options.map((o) => ({
        id: o.id,
        text: tr(o.translations, lang)?.text ?? "",
        order: o.order,
      })),
    }));
  }

  /** [T12+T11] Home kartalari uchun yig'ma: xatolar banki + navbat holati. */
  async summary(userId: string) {
    const now = new Date();
    const [wrong, due, leeches, next] = await Promise.all([
      this.wrongQuestionIds(userId),
      this.prisma.reviewItem.count({ where: { userId, suspended: false, dueAt: { lte: now } } }),
      this.prisma.reviewItem.count({ where: { userId, suspended: true } }),
      // [PAST] Keyingi takrorlash muddati — due=0 bo'lganda blok butunlay yashirilmasin
      this.prisma.reviewItem.findFirst({
        where: { userId, suspended: false, dueAt: { gt: now } },
        orderBy: { dueAt: "asc" },
        select: { dueAt: true },
      }),
    ]);
    return { mistakes: wrong.length, due, leeches, nextDueAt: next?.dueAt?.toISOString() ?? null };
  }

  /** [T12] Xatolar banki ro'yxati (bepul: oxirgi FREE_MISTAKES_LIMIT, premium: to'liq). */
  async mistakes(userId: string, lang: string) {
    const wrong = await this.wrongQuestionIds(userId);
    const premium = await this.isPremium(userId);
    const capped = premium ? wrong.slice(0, 100) : wrong.slice(0, FREE_MISTAKES_LIMIT);
    const qs = await this.loadQuestions(
      capped.map((w) => w.questionId),
      lang,
    );
    return {
      total: wrong.length,
      shown: qs.length,
      premiumLimited: !premium && wrong.length > FREE_MISTAKES_LIMIT,
      items: qs.map((q) => ({ questionId: q.id, content: q.content, topicName: q.topicName })),
    };
  }

  /** [T12] "Xatolarimdan test" — mistakes-attempt (statistikaga kirmaydi). */
  async startMistakes(userId: string, lang: string) {
    const wrong = await this.wrongQuestionIds(userId);
    if (!wrong.length) throw new BadRequestException("Xatolar banki bo'sh");
    const premium = await this.isPremium(userId);
    const pool = premium ? wrong : wrong.slice(0, FREE_MISTAKES_LIMIT);
    let questions = await this.loadQuestions(
      pool.slice(0, SESSION_CAP * 2).map((w) => w.questionId),
      lang,
    );
    questions = interleaveByTopic(questions).slice(0, SESSION_CAP); // [T15]
    return this.createSession(userId, "mistakes", questions);
  }

  /** [T11] Takrorlash navbatidan sessiya. */
  async startReview(userId: string, lang: string) {
    const due = await this.prisma.reviewItem.findMany({
      where: { userId, suspended: false, dueAt: { lte: new Date() } },
      orderBy: { dueAt: "asc" },
      take: SESSION_CAP * 2,
    });
    if (!due.length) throw new BadRequestException("Takrorlash navbati bo'sh");
    let questions = await this.loadQuestions(
      due.map((d) => d.questionId),
      lang,
    );
    questions = interleaveByTopic(questions).slice(0, SESSION_CAP); // [T15]
    return this.createSession(userId, "review", questions);
  }

  private async createSession(
    userId: string,
    kind: "mistakes" | "review",
    questions: { id: string }[],
  ) {
    if (!questions.length) throw new BadRequestException("Savollar topilmadi");
    const attempt = await this.prisma.attempt.create({
      data: {
        userId,
        testId: null,
        kind,
        status: "in_progress",
        meta: JSON.stringify({ questionIds: questions.map((q) => q.id) }),
      },
    });
    return {
      attemptId: attempt.id,
      startedAt: attempt.startedAt,
      deadlineAt: null, // mashqda taymer yo'q
      serverNow: new Date().toISOString(),
      resumed: false,
      answers: [],
      id: kind,
      kind,
      title: "", // client i18n orqali nomlaydi
      timeLimit: 0,
      questions,
    };
  }
}
