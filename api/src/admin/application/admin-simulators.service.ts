import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  ADMIN_SIMULATORS_REPOSITORY,
  type AdminSimulatorsRepository,
  type SimulatorDetailRow,
  type SimulatorTranslationInput,
  type SituationInput,
} from "./admin-simulators.repository";

export interface StatDef {
  key: string;
  label?: string;
  color?: string;
  initial: number;
}

export interface RankDef {
  min: number;
  name: string;
  emoji?: string;
  desc?: string;
}

export interface CreateSimulatorDto {
  moduleId?: string;
  order?: number;
  tier?: string;
  isDemo?: boolean;
  passPercent?: number;
  color?: string;
  stats?: StatDef[];
  ranks?: RankDef[];
  translations: SimulatorTranslationInput[];
  situations: {
    order?: number;
    translations: { lang: string; content: string }[];
    choices: {
      order?: number;
      statEffects?: Record<string, number>;
      translations: { lang: string; text: string }[];
    }[];
  }[];
}

export interface UpdateSimulatorDto {
  moduleId?: string;
  order?: number;
  tier?: string;
  isDemo?: boolean;
  passPercent?: number;
  color?: string;
  isActive?: boolean;
  stats?: StatDef[];
  ranks?: RankDef[];
}

export interface CreateSituationDto {
  order?: number;
  translations: { lang: string; content: string }[];
  choices: {
    order?: number;
    statEffects?: Record<string, number>;
    translations: { lang: string; text: string }[];
  }[];
}

/** Admin simulators and their situations. */
@Injectable()
export class AdminSimulatorsService {
  constructor(
    @Inject(ADMIN_SIMULATORS_REPOSITORY) private readonly repo: AdminSimulatorsRepository,
  ) {}

  async createSimulator(dto: CreateSimulatorDto) {
    const situations: SituationInput[] = (dto.situations ?? []).map((s, si) => ({
      order: s.order ?? si + 1,
      translations: s.translations,
      choices: s.choices.map((c, ci) => ({
        order: c.order ?? ci + 1,
        statEffects: JSON.stringify(c.statEffects ?? {}),
        translations: c.translations,
      })),
    }));
    return this.repo.createSimulator({
      moduleId: dto.moduleId ?? null,
      order: dto.order ?? 0,
      tier: dto.tier ?? "free",
      isDemo: dto.isDemo ?? false,
      passPercent: dto.passPercent ?? 60,
      color: dto.color ?? null,
      stats: JSON.stringify(dto.stats ?? []),
      ranks: JSON.stringify(dto.ranks ?? []),
      translations: dto.translations,
      situations,
    });
  }

  async listSimulators() {
    const sims = await this.repo.listSimulators();
    return sims.map((s) => ({
      id: s.id,
      name: s.translations.find((x) => x.lang === "uz")?.name ?? s.translations[0]?.name ?? "",
      mode: s.mode, // [psycho] admin sim'ni ajratsin (psycho = arxetip profil)
      tier: s.tier,
      isDemo: s.isDemo,
      passPercent: s.passPercent,
      situationCount: s._count.situations,
    }));
  }

  async updateSimulator(id: string, dto: UpdateSimulatorDto) {
    const sim = await this.repo.findSimulator(id);
    if (!sim) throw new NotFoundException("Simulyator topilmadi");
    const updated = await this.repo.updateSimulator(id, {
      moduleId: dto.moduleId ?? undefined,
      order: dto.order ?? undefined,
      tier: dto.tier ?? undefined,
      isDemo: dto.isDemo ?? undefined,
      passPercent: dto.passPercent ?? undefined,
      color: dto.color ?? undefined,
      isActive: dto.isActive ?? undefined,
      stats: dto.stats === undefined ? undefined : JSON.stringify(dto.stats),
      ranks: dto.ranks === undefined ? undefined : JSON.stringify(dto.ranks),
    });
    return { id: updated.id, updated: true };
  }

  async softDeleteSimulator(id: string) {
    const sim = await this.repo.findSimulator(id);
    if (!sim) throw new NotFoundException("Simulyator topilmadi");
    await this.repo.softDeleteSimulator(id, new Date());
    return { id, deleted: true };
  }

  /** Mavjud simulyatorga situatsiya + tanlovlar qo'shadi (admin content-authoring). */
  async createSituation(simulatorId: string, dto: CreateSituationDto) {
    const sim = await this.repo.findActiveSimulator(simulatorId);
    if (!sim) throw new NotFoundException("Simulyator topilmadi");
    if (!dto.choices || dto.choices.length < 2) {
      throw new BadRequestException("Kamida 2 ta tanlov kerak");
    }
    const count = await this.repo.countActiveSituations(simulatorId);
    const situation = await this.repo.createSituation(simulatorId, {
      order: dto.order ?? count + 1,
      translations: dto.translations,
      choices: dto.choices.map((c, ci) => ({
        order: c.order ?? ci + 1,
        statEffects: JSON.stringify(c.statEffects ?? {}),
        translations: c.translations,
      })),
    });
    return { id: situation.id, simulatorId, choiceCount: situation.choiceCount };
  }

  async softDeleteSituation(id: string) {
    const situation = await this.repo.findSituation(id);
    if (!situation) throw new NotFoundException("Situatsiya topilmadi");
    await this.repo.softDeleteSituation(id);
    return { id, deleted: true };
  }

  /** Simulyator detali (admin) — situatsiyalar + tanlovlar (statEffects bilan). */
  async getSimulatorDetail(id: string, lang = "uz") {
    const sim = await this.repo.findActiveSimulatorDetail(id);
    if (!sim) throw new NotFoundException("Simulyator topilmadi");
    return detailView(sim, lang);
  }
}

/** Detail view: the text in `lang`, falling back to uz, then the first one. */
function detailView(sim: SimulatorDetailRow, lang: string) {
  const pick = <T extends { lang: string }>(arr: T[]): T | undefined =>
    arr.find((x) => x.lang === lang) ?? arr.find((x) => x.lang === "uz") ?? arr[0];
  return {
    id: sim.id,
    situations: sim.situations.map((s) => ({
      id: s.id,
      order: s.order,
      content: (pick(s.translations) as { content?: string } | undefined)?.content ?? "",
      choices: s.choices.map((c) => ({
        id: c.id,
        order: c.order,
        text: (pick(c.translations) as { text?: string } | undefined)?.text ?? "",
      })),
    })),
  };
}
