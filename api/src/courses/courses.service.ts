import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { computeProgress } from "./progress";

function tr<T extends { lang: string }>(arr: T[], lang: string): T | undefined {
  return arr.find((x) => x.lang === lang) ?? arr.find((x) => x.lang === "uz") ?? arr[0];
}

@Injectable()
export class CoursesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * [B1/Y1] Dars paywall — fail-closed va BIRLASHGAN: kurs (isPremium yoki tier)
   * YOKI darsning o'zi premium bo'lsa, premium/admin foydalanuvchi talab qilinadi.
   * Ilgari faqat `lesson.tier` tekshirilardi — premium kurs sotilib darslarga
   * alohida tier berilmasa, bepul user to'liq kontentni olardi.
   */
  private async assertLessonAccess(
    userId: string,
    lesson: { tier: string; courseId: string | null },
  ) {
    const course = lesson.courseId
      ? await this.prisma.course.findUnique({
          where: { id: lesson.courseId },
          select: { isPremium: true, isDemo: true, tier: true },
        })
      : null;
    const premiumRequired =
      lesson.tier !== "free" ||
      (!!course &&
        !course.isDemo &&
        (course.isPremium || (course.tier !== "free" && course.tier !== "demo")));
    if (!premiumRequired) return;
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isPremium: true, role: true },
    });
    const allowed = u?.role === "admin" || u?.role === "superadmin" || u?.isPremium === true;
    if (!allowed) throw new ForbiddenException("Bu dars premium — tarifni yangilang");
  }

  /** Kurslar ro'yxati — i18n, tier/demo, darslar soni + foydalanuvchi tugatgan darslar soni. */
  async list(userId: string, lang: string) {
    const courses = await this.prisma.course.findMany({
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

    const completedByCourse = await this.completedLessonIdsByCourse(userId, courses);

    return courses.map((c) => {
      const lessonIds = c.lessons.map((l) => l.id);
      const completedCount = lessonIds.filter((id) => completedByCourse.has(id)).length;
      return {
        id: c.id,
        title: tr(c.translations, lang)?.title ?? "",
        description: tr(c.translations, lang)?.description ?? "",
        category: c.category,
        tier: c.tier,
        isPremium: c.isPremium,
        isDemo: c.isDemo,
        lessonsCount: lessonIds.length,
        completedCount,
        percentage: computeProgress(completedCount, lessonIds.length),
      };
    });
  }

  /** Kurs detali — darslar ro'yxati (body YO'Q; ro'yxatda faqat sarlavha + tugatilgan holat). */
  async getCourse(userId: string, id: string, lang: string) {
    const course = await this.prisma.course.findFirst({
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
    if (!course) throw new NotFoundException("Kurs topilmadi");

    const completedIds = await this.completedLessonIdsForCourse(userId, course.id);

    return {
      id: course.id,
      title: tr(course.translations, lang)?.title ?? "",
      description: tr(course.translations, lang)?.description ?? "",
      category: course.category,
      tier: course.tier,
      isPremium: course.isPremium,
      isDemo: course.isDemo,
      lessonsCount: course.lessons.length,
      lessons: course.lessons.map((l) => ({
        id: l.id,
        title: tr(l.translations, lang)?.title ?? "",
        order: l.order,
        tier: l.tier,
        completed: completedIds.has(l.id),
      })),
    };
  }

  /** Bitta dars — body (mazmun) bilan. */
  async getLesson(userId: string, id: string, lang: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id, isDeleted: false },
      include: { translations: true },
    });
    if (!lesson) throw new NotFoundException("Dars topilmadi");
    // [B1/Y1] Paywall — kurs YOKI dars premium bo'lsa fail-closed.
    await this.assertLessonAccess(userId, lesson);
    const attempt = await this.prisma.lessonAttempt.findUnique({
      where: { userId_lessonId: { userId, lessonId: id } },
    });
    const translation = tr(lesson.translations, lang);
    let steps: unknown[] | undefined;
    if (translation?.stepsJson) {
      try {
        const parsed: unknown = JSON.parse(translation.stepsJson);
        if (Array.isArray(parsed) && parsed.length > 0) steps = parsed;
      } catch {
        steps = undefined; // yaroqsiz JSON — halol fallback (frontend body'дан learn quradi)
      }
    }
    return {
      id: lesson.id,
      courseId: lesson.courseId,
      title: translation?.title ?? "",
      body: translation?.body ?? "",
      steps, // ixtiyoriy — bo'lsa frontend 1:1 interaktiv qadamlarni render qiladi
      order: lesson.order,
      tier: lesson.tier,
      status: attempt?.status ?? null,
      progressPercent: attempt?.progressPercent ?? 0,
    };
  }

  /** Dars-urinishni boshlash — mavjud bo'lsa qaytaradi (upsert), aks holda in_progress yaratadi. */
  async startAttempt(userId: string, lessonId: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, isDeleted: false },
    });
    if (!lesson) throw new NotFoundException("Dars topilmadi");
    // [B1/Y1] start ham gate qilinadi — aks holda paywall'ni chetlab progress ochilardi.
    await this.assertLessonAccess(userId, lesson);
    const attempt = await this.prisma.lessonAttempt.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      create: { userId, lessonId, status: "in_progress", progressPercent: 0 },
      update: {},
    });
    return {
      attemptId: attempt.id,
      lessonId: attempt.lessonId,
      status: attempt.status,
      progressPercent: attempt.progressPercent,
      startedAt: attempt.startedAt,
    };
  }

  /** Dars-urinishni tugatish — completed, progressPercent=100. */
  async complete(userId: string, attemptId: string) {
    const attempt = await this.prisma.lessonAttempt.findUnique({
      where: { id: attemptId },
    });
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    // [P21] Status-guard: allaqachon tugatilgan dars-urinishni QAYTA finish qilmaymiz
    // (aks holda finishedAt har chaqiruvda yangilanardi — simulyator finish() bilan bir naqsh).
    const updated =
      attempt.status === "completed"
        ? attempt
        : await this.prisma.lessonAttempt.update({
            where: { id: attemptId },
            data: { status: "completed", progressPercent: 100, finishedAt: new Date() },
          });
    return {
      attemptId: updated.id,
      lessonId: updated.lessonId,
      status: updated.status,
      progressPercent: updated.progressPercent,
      finishedAt: updated.finishedAt,
    };
  }

  /** Har kurs bo'yicha progress: {courseId, total, completed, percentage}. */
  async myProgress(userId: string) {
    const courses = await this.prisma.course.findMany({
      where: { isDeleted: false, isActive: true },
      include: {
        lessons: {
          where: { isDeleted: false, isActive: true },
          select: { id: true },
        },
      },
      orderBy: { order: "asc" },
    });
    const completedByCourse = await this.completedLessonIdsByCourse(userId, courses);
    return courses.map((c) => {
      const lessonIds = c.lessons.map((l) => l.id);
      const completed = lessonIds.filter((id) => completedByCourse.has(id)).length;
      const total = lessonIds.length;
      return {
        courseId: c.id,
        total,
        completed,
        percentage: computeProgress(completed, total),
      };
    });
  }

  /** Ushbu kurs uchun foydalanuvchi tugatgan dars id'lari to'plami. */
  private async completedLessonIdsForCourse(userId: string, courseId: string) {
    const done = await this.prisma.lessonAttempt.findMany({
      where: { userId, status: "completed", lesson: { courseId } },
      select: { lessonId: true },
    });
    return new Set(done.map((d) => d.lessonId));
  }

  /** Barcha kurslar bo'yicha foydalanuvchi tugatgan dars id'lari (bitta so'rov). */
  private async completedLessonIdsByCourse(
    userId: string,
    courses: { lessons: { id: string }[] }[],
  ) {
    const allLessonIds = courses.flatMap((c) => c.lessons.map((l) => l.id));
    if (allLessonIds.length === 0) return new Set<string>();
    const done = await this.prisma.lessonAttempt.findMany({
      where: { userId, status: "completed", lessonId: { in: allLessonIds } },
      select: { lessonId: true },
    });
    return new Set(done.map((d) => d.lessonId));
  }
}
