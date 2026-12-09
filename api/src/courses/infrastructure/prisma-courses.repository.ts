import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { CoursesRepository } from "../application/courses.repository";

/** Prisma adapter of the courses port. Returns Prisma rows as they are; select and include stay as before. */
@Injectable()
export class PrismaCoursesRepository implements CoursesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findCourseAccess(courseId: string) {
    return this.prisma.course.findUnique({
      where: { id: courseId },
      select: { isPremium: true, isDemo: true, tier: true },
    });
  }

  listActiveWithLessonIds() {
    return this.prisma.course.findMany({
      where: { isDeleted: false, isActive: true },
      include: {
        translations: true,
        lessons: {
          where: { isDeleted: false, isActive: true },
          select: { id: true },
        },
      },
      orderBy: { order: "asc" },
    });
  }

  listActiveLessonIds() {
    return this.prisma.course.findMany({
      where: { isDeleted: false, isActive: true },
      include: {
        lessons: {
          where: { isDeleted: false, isActive: true },
          select: { id: true },
        },
      },
      orderBy: { order: "asc" },
    });
  }

  findDetail(id: string) {
    return this.prisma.course.findFirst({
      where: { id, isDeleted: false },
      include: {
        translations: true,
        lessons: {
          where: { isDeleted: false, isActive: true },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
  }

  findLessonWithTranslations(id: string) {
    return this.prisma.lesson.findFirst({
      where: { id, isDeleted: false },
      include: { translations: true },
    });
  }

  findLessonNotDeleted(id: string) {
    return this.prisma.lesson.findFirst({ where: { id, isDeleted: false } });
  }

  findLessonAttempt(userId: string, lessonId: string) {
    return this.prisma.lessonAttempt.findUnique({
      where: { userId_lessonId: { userId, lessonId } },
    });
  }

  upsertInProgress(userId: string, lessonId: string) {
    return this.prisma.lessonAttempt.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      create: { userId, lessonId, status: "in_progress", progressPercent: 0 },
      update: {},
    });
  }

  findLessonAttemptById(attemptId: string) {
    return this.prisma.lessonAttempt.findUnique({ where: { id: attemptId } });
  }

  markLessonCompleted(attemptId: string, finishedAt: Date) {
    return this.prisma.lessonAttempt.update({
      where: { id: attemptId },
      data: { status: "completed", progressPercent: 100, finishedAt },
    });
  }

  async completedLessonIdsInCourse(userId: string, courseId: string): Promise<string[]> {
    const done = await this.prisma.lessonAttempt.findMany({
      where: { userId, status: "completed", lesson: { courseId } },
      select: { lessonId: true },
    });
    return done.map((d) => d.lessonId);
  }

  async completedLessonIdsIn(userId: string, lessonIds: string[]): Promise<string[]> {
    const done = await this.prisma.lessonAttempt.findMany({
      where: { userId, status: "completed", lessonId: { in: lessonIds } },
      select: { lessonId: true },
    });
    return done.map((d) => d.lessonId);
  }

  findUserAccess(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { isPremium: true, role: true },
    });
  }
}
