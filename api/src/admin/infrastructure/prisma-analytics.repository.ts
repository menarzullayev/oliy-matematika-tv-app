import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { AnalyticsRepository } from "../application/analytics.repository";

@Injectable()
export class PrismaAnalyticsRepository implements AnalyticsRepository {
  constructor(private readonly prisma: PrismaService) {}

  countUsers() {
    return this.prisma.user.count();
  }

  countPremiumUsers() {
    return this.prisma.user.count({ where: { isPremium: true } });
  }

  findAttemptStatuses() {
    return this.prisma.attempt.findMany({ select: { status: true } });
  }

  findSimulatorAttemptStatuses() {
    return this.prisma.simulatorAttempt.findMany({ select: { status: true } });
  }

  findLessonAttemptStatuses() {
    return this.prisma.lessonAttempt.findMany({ select: { status: true } });
  }

  findPaymentRequests() {
    return this.prisma.paymentRequest.findMany({ select: { status: true, amount: true } });
  }

  countCertificates() {
    return this.prisma.certificate.count({ where: { isDeleted: false } });
  }

  countLiveParticipants() {
    return this.prisma.liveParticipant.count();
  }

  countDuels() {
    return this.prisma.duel.count();
  }
}
