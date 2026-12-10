import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  AdminCoursesRepository,
  CourseInput,
  CourseListRow,
  CourseUpdate,
  LessonTranslationValues,
  LessonUpdate,
} from "../application/admin-courses.repository";

@Injectable()
export class PrismaAdminCoursesRepository implements AdminCoursesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createCourse(input: CourseInput) {
    const course = await this.prisma.course.create({
      data: {
        moduleId: input.moduleId,
        category: input.category,
        order: input.order,
        tier: input.tier,
        isPremium: input.isPremium,
        isDemo: input.isDemo,
        translations: { create: input.translations },
        lessons: {
          create: input.lessons.map((l) => ({
            order: l.order,
            tier: l.tier,
            translations: { create: l.translations },
          })),
        },
      },
      include: { _count: { select: { lessons: true } } },
    });
    return { id: course.id, lessonsCount: course._count.lessons };
  }

  listCourses(): Promise<CourseListRow[]> {
    return this.prisma.course.findMany({
      where: { isDeleted: false },
      include: { translations: true, _count: { select: { lessons: true } } },
      orderBy: { order: "asc" },
    });
  }

  findCourse(id: string) {
    return this.prisma.course.findUnique({ where: { id } });
  }

  updateCourse(id: string, data: CourseUpdate) {
    return this.prisma.course.update({
      where: { id },
      data: {
        moduleId: data.moduleId,
        category: data.category,
        order: data.order,
        tier: data.tier,
        isPremium: data.isPremium,
        isDemo: data.isDemo,
        isActive: data.isActive,
      },
    });
  }

  async softDeleteCourse(id: string, deletedAt: Date) {
    await this.prisma.course.update({ where: { id }, data: { isDeleted: true, deletedAt } });
  }

  createLesson(
    courseId: string,
    input: {
      order: number;
      tier: string;
      translations: { lang: string; title: string; body: string }[];
    },
  ) {
    return this.prisma.lesson.create({
      data: {
        courseId,
        order: input.order,
        tier: input.tier,
        translations: { create: input.translations },
      },
    });
  }

  findLesson(id: string) {
    return this.prisma.lesson.findUnique({ where: { id } });
  }

  async updateLesson(id: string, data: LessonUpdate) {
    await this.prisma.lesson.update({
      where: { id },
      data: { order: data.order, tier: data.tier, isActive: data.isActive },
    });
  }

  async upsertLessonTranslation(lessonId: string, t: LessonTranslationValues) {
    await this.prisma.lessonTranslation.upsert({
      where: { lessonId_lang: { lessonId, lang: t.lang } },
      create: { lessonId, lang: t.lang, title: t.title, body: t.body, stepsJson: t.stepsJson },
      update: { title: t.title, body: t.body, stepsJson: t.stepsJson },
    });
  }

  async softDeleteLesson(id: string, deletedAt: Date) {
    await this.prisma.lesson.update({ where: { id }, data: { isDeleted: true, deletedAt } });
  }
}
