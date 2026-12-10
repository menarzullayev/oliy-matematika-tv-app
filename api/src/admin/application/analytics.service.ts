import { Inject, Injectable } from "@nestjs/common";
import { buildAnalytics, type AnalyticsResult } from "../domain/analytics";
import { ANALYTICS_REPOSITORY, type AnalyticsRepository } from "./analytics.repository";

/**
 * Read-only KPI agregatori. Repository'dan count/select qiladi va sof
 * `buildAnalytics` funksiyasiga uzatadi (hisob mantiqi domain'da test qilinadi).
 */
@Injectable()
export class AnalyticsService {
  constructor(@Inject(ANALYTICS_REPOSITORY) private readonly repo: AnalyticsRepository) {}

  async overview(): Promise<AnalyticsResult> {
    const [
      totalUsers,
      premiumUsers,
      attempts,
      simulatorAttempts,
      lessonAttempts,
      paymentRequests,
      certificates,
      liveParticipations,
      duels,
    ] = await Promise.all([
      this.repo.countUsers(),
      this.repo.countPremiumUsers(),
      this.repo.findAttemptStatuses(),
      this.repo.findSimulatorAttemptStatuses(),
      this.repo.findLessonAttemptStatuses(),
      this.repo.findPaymentRequests(),
      this.repo.countCertificates(),
      this.repo.countLiveParticipants(),
      this.repo.countDuels(),
    ]);

    return buildAnalytics({
      totalUsers,
      premiumUsers,
      attempts,
      simulatorAttempts,
      lessonAttempts,
      paymentRequests,
      certificates,
      liveParticipations,
      duels,
    });
  }
}
