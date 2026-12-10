import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  AdminSimulatorsRepository,
  ChoiceInput,
  SimulatorDetailRow,
  SimulatorInput,
  SimulatorListRow,
  SimulatorUpdate,
} from "../application/admin-simulators.repository";

@Injectable()
export class PrismaAdminSimulatorsRepository implements AdminSimulatorsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createSimulator(input: SimulatorInput) {
    const sim = await this.prisma.simulator.create({
      data: {
        moduleId: input.moduleId,
        order: input.order,
        tier: input.tier,
        isDemo: input.isDemo,
        passPercent: input.passPercent,
        color: input.color,
        stats: input.stats,
        ranks: input.ranks,
        translations: { create: input.translations },
        situations: {
          create: input.situations.map((s) => ({
            order: s.order,
            translations: { create: s.translations },
            choices: { create: s.choices.map(choiceData) },
          })),
        },
      },
      include: { _count: { select: { situations: true } } },
    });
    return { id: sim.id, situationCount: sim._count.situations };
  }

  listSimulators(): Promise<SimulatorListRow[]> {
    return this.prisma.simulator.findMany({
      where: { isDeleted: false },
      include: { translations: true, _count: { select: { situations: true } } },
      orderBy: { order: "asc" },
    });
  }

  findSimulator(id: string) {
    return this.prisma.simulator.findUnique({ where: { id } });
  }

  findActiveSimulator(id: string) {
    return this.prisma.simulator.findFirst({ where: { id, isDeleted: false } });
  }

  updateSimulator(id: string, data: SimulatorUpdate) {
    return this.prisma.simulator.update({
      where: { id },
      data: {
        moduleId: data.moduleId,
        order: data.order,
        tier: data.tier,
        isDemo: data.isDemo,
        passPercent: data.passPercent,
        color: data.color,
        isActive: data.isActive,
        stats: data.stats,
        ranks: data.ranks,
      },
    });
  }

  async softDeleteSimulator(id: string, deletedAt: Date) {
    await this.prisma.simulator.update({ where: { id }, data: { isDeleted: true, deletedAt } });
  }

  countActiveSituations(simulatorId: string) {
    return this.prisma.situation.count({ where: { simulatorId, isDeleted: false } });
  }

  async createSituation(
    simulatorId: string,
    input: {
      order: number;
      translations: { lang: string; content: string }[];
      choices: ChoiceInput[];
    },
  ) {
    const situation = await this.prisma.situation.create({
      data: {
        simulatorId,
        order: input.order,
        translations: { create: input.translations },
        choices: { create: input.choices.map(choiceData) },
      },
      include: { _count: { select: { choices: true } } },
    });
    return { id: situation.id, choiceCount: situation._count.choices };
  }

  findSituation(id: string) {
    return this.prisma.situation.findUnique({ where: { id } });
  }

  async softDeleteSituation(id: string) {
    await this.prisma.situation.update({ where: { id }, data: { isDeleted: true } });
  }

  findActiveSimulatorDetail(id: string): Promise<SimulatorDetailRow | null> {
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
}

/** A situation's choice as the nested create writes it. */
function choiceData(c: ChoiceInput) {
  return { order: c.order, statEffects: c.statEffects, translations: { create: c.translations } };
}
