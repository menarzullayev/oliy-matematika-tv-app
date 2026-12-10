/** Port of the admin simulators: simulators and their situations (one method per query of the old code). */

export const ADMIN_SIMULATORS_REPOSITORY = Symbol("ADMIN_SIMULATORS_REPOSITORY");

export interface SimulatorTranslationInput {
  lang: string;
  name: string;
  introText?: string;
  description?: string;
}

export interface ChoiceInput {
  order: number;
  statEffects: string; // JSON text, as stored
  translations: { lang: string; text: string }[];
}

export interface SituationInput {
  order: number;
  translations: { lang: string; content: string }[];
  choices: ChoiceInput[];
}

export interface SimulatorInput {
  moduleId: string | null;
  order: number;
  tier: string;
  isDemo: boolean;
  passPercent: number;
  color: string | null;
  stats: string; // JSON text
  ranks: string; // JSON text
  translations: SimulatorTranslationInput[];
  situations: SituationInput[];
}

export interface SimulatorUpdate {
  moduleId?: string;
  order?: number;
  tier?: string;
  isDemo?: boolean;
  passPercent?: number;
  color?: string;
  isActive?: boolean;
  stats?: string;
  ranks?: string;
}

export interface SimulatorListRow {
  id: string;
  mode: string;
  tier: string;
  isDemo: boolean;
  passPercent: number;
  translations: { lang: string; name: string }[];
  _count: { situations: number };
}

export interface SimulatorDetailRow {
  id: string;
  translations: { lang: string }[];
  situations: {
    id: string;
    order: number;
    translations: { lang: string; content: string }[];
    choices: {
      id: string;
      order: number;
      translations: { lang: string; text: string }[];
    }[];
  }[];
}

export interface AdminSimulatorsRepository {
  createSimulator(input: SimulatorInput): Promise<{ id: string; situationCount: number }>;
  listSimulators(): Promise<SimulatorListRow[]>;
  findSimulator(id: string): Promise<{ id: string } | null>;
  findActiveSimulator(id: string): Promise<{ id: string } | null>;
  updateSimulator(id: string, data: SimulatorUpdate): Promise<{ id: string }>;
  softDeleteSimulator(id: string, deletedAt: Date): Promise<void>;
  countActiveSituations(simulatorId: string): Promise<number>;
  createSituation(
    simulatorId: string,
    input: {
      order: number;
      translations: { lang: string; content: string }[];
      choices: ChoiceInput[];
    },
  ): Promise<{ id: string; choiceCount: number }>;
  findSituation(id: string): Promise<{ id: string } | null>;
  softDeleteSituation(id: string): Promise<void>;
  findActiveSimulatorDetail(id: string): Promise<SimulatorDetailRow | null>;
}
