import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  LiveRepository,
  LiveTestCreateInput,
  LiveTestUpdateInput,
} from "../application/live.repository";

/** P2002 = a unique constraint was hit (repeat answer, double queue claim); the adapter turns it into a result. */
function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

/** Prisma adapter of the live port. Queries, includes, selects and transactions are the ones the services had. */
@Injectable()
export class PrismaLiveRepository implements LiveRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ─── live tests ───
  listActiveLiveTests() {
    return this.prisma.liveTest.findMany({
      where: { isDeleted: false, isActive: true },
      include: { translations: true },
      orderBy: [{ scheduledTime: "asc" }, { createdAt: "desc" }],
    });
  }

  findLiveTestWithTranslations(id: string) {
    return this.prisma.liveTest.findFirst({
      where: { id, isDeleted: false },
      include: { translations: true },
    });
  }

  findLiveTestForJoin(id: string) {
    return this.prisma.liveTest.findFirst({ where: { id, isDeleted: false, isActive: true } });
  }

  findLiveTestNotDeleted(id: string) {
    return this.prisma.liveTest.findFirst({ where: { id, isDeleted: false } });
  }

  listScheduledLiveTests() {
    return this.prisma.liveTest.findMany({
      where: { isDeleted: false, isActive: true, scheduledTime: { not: null } },
      select: { id: true, scheduledTime: true, isActive: true, isDeleted: true },
    });
  }

  createLiveTest(data: LiveTestCreateInput) {
    return this.prisma.liveTest.create({ data });
  }

  listAllLiveTests() {
    return this.prisma.liveTest.findMany({
      where: { isDeleted: false },
      include: { translations: true, _count: { select: { sessions: true } } },
      orderBy: { createdAt: "desc" },
    });
  }

  findLiveTestById(id: string) {
    return this.prisma.liveTest.findUnique({ where: { id } });
  }

  updateLiveTest(id: string, data: LiveTestUpdateInput) {
    return this.prisma.liveTest.update({ where: { id }, data });
  }

  async softDeleteLiveTest(id: string, now: Date) {
    await this.prisma.liveTest.update({ where: { id }, data: { isDeleted: true, deletedAt: now } });
  }

  // ─── questions ───
  listQuestionsForPlay(ids: string[]) {
    return this.prisma.question.findMany({
      where: { id: { in: ids }, isDeleted: false },
      include: {
        translations: true,
        options: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
  }

  findQuestionForAnswer(questionId: string) {
    return this.prisma.question.findFirst({
      where: { id: questionId, isDeleted: false },
      include: { options: { where: { isDeleted: false }, select: { id: true, isCorrect: true } } },
    });
  }

  listFallbackQuestionIds(take: number) {
    return this.prisma.question.findMany({
      where: { isDeleted: false, isActive: true },
      select: { id: true },
      take,
      orderBy: { createdAt: "desc" },
    });
  }

  // ─── sessions and participants ───
  findLatestSession(liveTestId: string) {
    return this.prisma.liveSession.findFirst({
      where: { liveTestId, status: { in: ["scheduled", "active", "finished"] } },
      orderBy: { createdAt: "desc" },
    });
  }

  findOpenSession(liveTestId: string) {
    return this.prisma.liveSession.findFirst({
      where: { liveTestId, status: { in: ["scheduled", "active"] } },
      orderBy: { createdAt: "desc" },
    });
  }

  countParticipants(sessionId: string) {
    return this.prisma.liveParticipant.count({ where: { sessionId } });
  }

  createSession(liveTestId: string) {
    return this.prisma.liveSession.create({ data: { liveTestId, status: "active" } });
  }

  findSessionById(id: string) {
    return this.prisma.liveSession.findUnique({ where: { id } });
  }

  findSessionWithTest(id: string) {
    return this.prisma.liveSession.findUnique({ where: { id }, include: { liveTest: true } });
  }

  async markSessionFinished(id: string, now: Date) {
    await this.prisma.liveSession.update({
      where: { id },
      data: { status: "finished", finishedAt: now },
    });
  }

  listActiveSessionsWithLimit() {
    return this.prisma.liveSession.findMany({
      where: { status: "active" },
      select: { id: true, createdAt: true, liveTest: { select: { timeLimitMinutes: true } } },
    });
  }

  listSessionLeaderboardRows(sessionId: string) {
    return this.prisma.liveParticipant.findMany({ where: { sessionId }, include: { user: true } });
  }

  upsertParticipant(sessionId: string, userId: string) {
    return this.prisma.liveParticipant.upsert({
      where: { sessionId_userId: { sessionId, userId } },
      // [P5] Deadline'ni SERVER arm qiladi (birinchi savol) — client `question_view`
      // yubormasa ham per-savol muddat ishlaydi. Reconnect (update {}) deadline'ni saqlaydi.
      create: { sessionId, userId, questionStartedAt: new Date() },
      update: {},
    });
  }

  findParticipant(sessionId: string, userId: string) {
    return this.prisma.liveParticipant.findUnique({
      where: { sessionId_userId: { sessionId, userId } },
    });
  }

  findParticipantById(id: string) {
    return this.prisma.liveParticipant.findUnique({ where: { id } });
  }

  async setQuestionStarted(id: string, at: Date) {
    await this.prisma.liveParticipant.update({ where: { id }, data: { questionStartedAt: at } });
  }

  markParticipantCompleted(id: string) {
    return this.prisma.liveParticipant.update({ where: { id }, data: { isCompleted: true } });
  }

  async recordLiveAnswer(input: {
    sessionId: string;
    userId: string;
    questionId: string;
    optionId: string;
    isCorrect: boolean;
    participantId: string;
    delta: number;
  }) {
    // [O7] Idempotentlik DATA qatlamida: LiveAnswer create (unique) + atomik score
    // increment. Reconnect/2-tab bir savolni qayta ballab leaderboard'ni shishira
    // olmaydi. Takroriy → P2002 → oldingi holat qaytariladi.
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.liveAnswer.create({
          data: {
            sessionId: input.sessionId,
            userId: input.userId,
            questionId: input.questionId,
            optionId: input.optionId,
            isCorrect: input.isCorrect,
          },
        });
        return tx.liveParticipant.update({
          where: { id: input.participantId },
          // [P5] Keyingi savol deadline'ini SERVER arm qiladi (client question_view'siz).
          data: { score: { increment: input.delta }, questionStartedAt: new Date() },
        });
      });
      return { kind: "ok" as const, score: updated.score };
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      const prev = await this.prisma.liveAnswer.findUnique({
        where: {
          sessionId_userId_questionId: {
            sessionId: input.sessionId,
            userId: input.userId,
            questionId: input.questionId,
          },
        },
      });
      const p = await this.prisma.liveParticipant.findUnique({
        where: { id: input.participantId },
      });
      return {
        kind: "duplicate" as const,
        prevIsCorrect: prev?.isCorrect ?? null,
        score: p?.score ?? 0,
      };
    }
  }

  // ─── users ───
  findUserRole(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  }

  // ─── duels ───
  createBotDuel(input: { user1Id: string; questionIds: string; score2: number }) {
    return this.prisma.duel.create({
      data: {
        user1Id: input.user1Id,
        user2Id: null, // bot
        questionIds: input.questionIds,
        status: "active",
        // Bot fallback: raqib bali darhol hisoblanadi (server-side, ko'rinmas).
        score2: input.score2,
      },
    });
  }

  async claimQueueAndCreateDuel(input: { user1Id: string; user2Id: string; questionIds: string }) {
    // [O2] Atomik juftlash: duel yaratamiz va other'ni band qilamiz; agar
    // updateMany count===0 bo'lsa — boshqa jarayon uni allaqachon band qilgan (race).
    try {
      const duel = await this.prisma.$transaction(async (tx) => {
        const created = await tx.duel.create({
          data: {
            user1Id: input.user1Id,
            user2Id: input.user2Id,
            questionIds: input.questionIds,
            status: "active",
          },
        });
        const claimed = await tx.duelQueue.updateMany({
          where: { userId: input.user2Id, matchedDuelId: null },
          data: { matchedDuelId: created.id },
        });
        if (claimed.count === 0) throw new Error("QUEUE_RACE");
        return created;
      });
      return { kind: "matched" as const, duel };
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "QUEUE_RACE") return { kind: "race" as const };
      throw e;
    }
  }

  findDuel(id: string) {
    return this.prisma.duel.findUnique({ where: { id } });
  }

  findDuelWithUsers(id: string) {
    return this.prisma.duel.findUnique({ where: { id }, include: { user1: true, user2: true } });
  }

  listFinishedDuelsForUser(userId: string, take: number) {
    return this.prisma.duel.findMany({
      where: { status: "finished", OR: [{ user1Id: userId }, { user2Id: userId }] },
      orderBy: { finishedAt: "desc" },
      take,
      include: { user1: true, user2: true },
    });
  }

  async markDuelFinished(id: string, now: Date) {
    await this.prisma.duel.update({ where: { id }, data: { status: "finished", finishedAt: now } });
  }

  async recordDuelAnswer(input: {
    duelId: string;
    userId: string;
    questionId: string;
    optionId: string;
    isCorrect: boolean;
    field: "score1" | "score2";
    delta: number;
  }) {
    // [Y1] Idempotentlik DATA qatlamida: DuelAnswer create (unique) + atomik increment
    // bir tranzaksiyada. Takroriy javob → P2002 → oldingi natija qaytariladi.
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.duelAnswer.create({
          data: {
            duelId: input.duelId,
            userId: input.userId,
            questionId: input.questionId,
            optionId: input.optionId,
            isCorrect: input.isCorrect,
          },
        });
        return tx.duel.update({
          where: { id: input.duelId },
          data: { [input.field]: { increment: input.delta } },
        });
      });
      return { kind: "ok" as const, score1: updated.score1, score2: updated.score2 };
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      const prev = await this.prisma.duelAnswer.findUnique({
        where: {
          duelId_userId_questionId: {
            duelId: input.duelId,
            userId: input.userId,
            questionId: input.questionId,
          },
        },
      });
      const d = await this.prisma.duel.findUnique({ where: { id: input.duelId } });
      return {
        kind: "duplicate" as const,
        prevIsCorrect: prev?.isCorrect ?? null,
        score1: d?.score1 ?? 0,
        score2: d?.score2 ?? 0,
      };
    }
  }

  countDuelAnswersByUser(duelId: string) {
    return this.prisma.duelAnswer.groupBy({
      by: ["userId"],
      where: { duelId },
      _count: { _all: true },
    });
  }

  findQuestionTranslationFirst(questionId: string) {
    return this.prisma.questionTranslation.findFirst({
      where: { questionId },
      orderBy: { lang: "asc" },
    });
  }

  async sweepZombieDuels(cutoff: Date, now: Date): Promise<number> {
    const res = await this.prisma.duel.updateMany({
      where: { status: "active", startedAt: { lt: cutoff } },
      data: { status: "finished", finishedAt: now },
    });
    return res.count;
  }

  // ─── matchmaking queue ───
  async deleteStaleQueueRows(cutoff: Date): Promise<number> {
    const res = await this.prisma.duelQueue.deleteMany({
      where: { matchedDuelId: null, createdAt: { lt: cutoff } },
    });
    return res.count;
  }

  findQueueRow(userId: string) {
    return this.prisma.duelQueue.findUnique({ where: { userId } });
  }

  async deleteQueueRow(userId: string): Promise<number> {
    const res = await this.prisma.duelQueue.deleteMany({ where: { userId } });
    return res.count;
  }

  findFirstOtherQueueRow(userId: string) {
    return this.prisma.duelQueue.findFirst({
      where: { userId: { not: userId }, matchedDuelId: null },
      orderBy: { createdAt: "asc" },
    });
  }

  createQueueRow(userId: string, lang: string) {
    return this.prisma.duelQueue.create({ data: { userId, lang } });
  }
}
