/** Port of the simulator feature (simulators, situations, choices, attempts and the user's access). The Prisma adapter is bound in simulator.module.ts. */
export const SIMULATOR_REPOSITORY = Symbol("SIMULATOR_REPOSITORY");

export interface SimulatorRow {
  id: string;
  mode: string;
  tier: string;
  isDemo: boolean;
  isActive: boolean;
  isDeleted: boolean;
  order: number;
  color: string | null;
  passPercent: number;
  stats: string;
  ranks: string;
  archetypes: string;
}

export interface SituationWithChoices {
  id: string;
  order: number;
  translations: { lang: string; content: string }[];
  choices: {
    id: string;
    order: number;
    statEffects: string;
    translations: { lang: string; text: string }[];
  }[];
}

export interface SimulatorAttemptRow {
  id: string;
  userId: string;
  simulatorId: string;
  stats: string;
  answeredSituations: string | null;
  status: string;
  score: number;
  rank: string | null;
  startedAt: Date;
  finishedAt: Date | null;
}

export interface SimulatorRepository {
  /** Active, not deleted simulators of one mode, with translations and the situation count, oldest order first. */
  listActiveByMode(mode: string): Promise<
    (SimulatorRow & {
      translations: { lang: string; name: string; description: string | null }[];
      _count: { situations: number };
    })[]
  >;
  /** One simulator (not deleted) with translations and its situations with choices (not deleted, ordered). */
  findDetail(id: string): Promise<
    | (SimulatorRow & {
        translations: {
          lang: string;
          name: string;
          introText: string | null;
          description: string | null;
        }[];
        situations: SituationWithChoices[];
      })
    | null
  >;
  findNotDeleted(id: string): Promise<SimulatorRow | null>;
  /** The situations of a simulator in order, with translations and choices (not deleted). */
  listSituationsWithChoices(simulatorId: string): Promise<SituationWithChoices[]>;
  listSituationIds(simulatorId: string): Promise<{ id: string }[]>;
  findChoiceInSituation(
    choiceId: string,
    situationId: string,
  ): Promise<{ id: string; statEffects: string; situation: { simulatorId: string } } | null>;
  findUserAccess(userId: string): Promise<{ isPremium: boolean; role: string } | null>;
  createAttempt(input: {
    userId: string;
    simulatorId: string;
    stats: string;
  }): Promise<SimulatorAttemptRow>;
  findAttempt(attemptId: string): Promise<SimulatorAttemptRow | null>;
  findAttemptWithSimulator(
    attemptId: string,
  ): Promise<(SimulatorAttemptRow & { simulator: SimulatorRow | null }) | null>;
  /** Writes stats and answeredSituations. Not in a transaction; race R5 is kept. */
  recordAnswer(
    attemptId: string,
    data: { stats: string; answeredSituations: string },
  ): Promise<void>;
  /** Sets status completed with finishedAt, score and rank. No status condition; race R6 is kept. */
  markCompleted(
    attemptId: string,
    data: { finishedAt: Date; score: number; rank: string | null },
  ): Promise<void>;
  /** The user's 50 newest attempts, with the simulator title translations. */
  listRecentAttempts(userId: string): Promise<
    (SimulatorAttemptRow & {
      simulator: (SimulatorRow & { translations: { lang: string; name: string }[] }) | null;
    })[]
  >;
}
