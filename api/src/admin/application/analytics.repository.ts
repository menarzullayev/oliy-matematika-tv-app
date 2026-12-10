/** Port of the KPI reads: counts and status rows, one method per query of the old code. */

export const ANALYTICS_REPOSITORY = Symbol("ANALYTICS_REPOSITORY");

export interface AnalyticsRepository {
  countUsers(): Promise<number>;
  countPremiumUsers(): Promise<number>;
  findAttemptStatuses(): Promise<{ status: string }[]>;
  findSimulatorAttemptStatuses(): Promise<{ status: string }[]>;
  findLessonAttemptStatuses(): Promise<{ status: string }[]>;
  findPaymentRequests(): Promise<{ status: string; amount: number }[]>;
  countCertificates(): Promise<number>;
  countLiveParticipants(): Promise<number>;
  countDuels(): Promise<number>;
}
