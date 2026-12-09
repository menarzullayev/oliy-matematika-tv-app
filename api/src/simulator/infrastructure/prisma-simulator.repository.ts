import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { SimulatorRepository } from "../application/simulator.repository";

/** Prisma adapter of the simulator port. Returns Prisma rows as they are; select, include and order stay as before. */
@Injectable()
export class PrismaSimulatorRepository implements SimulatorRepository {
  constructor(private readonly prisma: PrismaService) {}

  listActiveByMode(mode: string) {
    return this.prisma.simulator.findMany({
      where: { isDeleted: false, isActive: true, mode },
      include: { translations: true, _count: { select: { situations: true } } },
      orderBy: { order: "asc" },
    });
  }

  findDetail(id: string) {
    return this.prisma.simulator.findFirst({
      where: { id, isDeleted: false },
      include: {
        translations: true,
        situations: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: {
            translations: true,
            choices: {
              where: { isDeleted: false },
              orderBy: { order: "asc" },
              include: { translations: true },
            },
          },
        },
      },
    });
  }

  findNotDeleted(id: string) {
    return this.prisma.simulator.findFirst({ where: { id, isDeleted: false } });
  }

  listSituationsWithChoices(simulatorId: string) {
    return this.prisma.situation.findMany({
      where: { simulatorId, isDeleted: false },
      orderBy: { order: "asc" },
      include: {
        translations: true,
        choices: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
  }

  listSituationIds(simulatorId: string) {
    return this.prisma.situation.findMany({
      where: { simulatorId, isDeleted: false },
      orderBy: { order: "asc" },
      select: { id: true },
    });
  }

  findChoiceInSituation(choiceId: string, situationId: string) {
    return this.prisma.choice.findFirst({
      where: { id: choiceId, situationId, isDeleted: false },
      include: { situation: true },
    });
  }

  findUserAccess(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { isPremium: true, role: true },
    });
  }

  createAttempt(input: { userId: string; simulatorId: string; stats: string }) {
    return this.prisma.simulatorAttempt.create({
      data: {
        userId: input.userId,
        simulatorId: input.simulatorId,
        stats: input.stats,
        status: "in_progress",
      },
    });
  }

  findAttempt(attemptId: string) {
    return this.prisma.simulatorAttempt.findUnique({ where: { id: attemptId } });
  }

  findAttemptWithSimulator(attemptId: string) {
    return this.prisma.simulatorAttempt.findUnique({
      where: { id: attemptId },
      include: { simulator: true },
    });
  }

  async recordAnswer(attemptId: string, data: { stats: string; answeredSituations: string }) {
    await this.prisma.simulatorAttempt.update({
      where: { id: attemptId },
      data: { stats: data.stats, answeredSituations: data.answeredSituations },
    });
  }

  async markCompleted(
    attemptId: string,
    data: { finishedAt: Date; score: number; rank: string | null },
  ) {
    await this.prisma.simulatorAttempt.update({
      where: { id: attemptId },
      data: {
        status: "completed",
        finishedAt: data.finishedAt,
        score: data.score,
        rank: data.rank,
      },
    });
  }

  listRecentAttempts(userId: string) {
    return this.prisma.simulatorAttempt.findMany({
      where: { userId },
      orderBy: { startedAt: "desc" },
      take: 50,
      include: { simulator: { include: { translations: true } } },
    });
  }
}
