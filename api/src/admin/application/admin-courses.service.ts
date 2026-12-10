import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  ADMIN_COURSES_REPOSITORY,
  type AdminCoursesRepository,
  type CourseInput,
} from "./admin-courses.repository";

export interface CreateCourseDto {
  moduleId?: string;
  category: string;
  order?: number;
  tier?: string;
  isPremium?: boolean;
  isDemo?: boolean;
  translations: { lang: string; title: string; description?: string }[];
  lessons: {
    order?: number;
    tier?: string;
    translations: { lang: string; title: string; body: string; stepsJson?: string }[];
  }[];
}

export interface UpdateCourseDto {
  moduleId?: string;
  category?: string;
  order?: number;
  tier?: string;
  isPremium?: boolean;
  isDemo?: boolean;
  isActive?: boolean;
}

export interface AddLessonDto {
  order?: number;
  tier?: string;
  translations: { lang: string; title: string; body: string; stepsJson?: string }[];
}

export interface UpdateLessonDto {
  order?: number;
  tier?: string;
  isActive?: boolean;
  translations?: { lang: string; title: string; body: string; stepsJson?: string }[];
}

/** Admin courses and lessons. */
@Injectable()
export class AdminCoursesService {
  constructor(@Inject(ADMIN_COURSES_REPOSITORY) private readonly repo: AdminCoursesRepository) {}

  async createCourse(dto: CreateCourseDto) {
    const input: CourseInput = {
      moduleId: dto.moduleId ?? null,
      category: dto.category,
      order: dto.order ?? 0,
      tier: dto.tier ?? "free",
      isPremium: dto.isPremium ?? false,
      isDemo: dto.isDemo ?? false,
      translations: dto.translations,
      lessons: (dto.lessons ?? []).map((l, li) => ({
        order: l.order ?? li + 1,
        tier: l.tier ?? "free",
        translations: l.translations,
      })),
    };
    return this.repo.createCourse(input);
  }

  async listCourses() {
    const courses = await this.repo.listCourses();
    return courses.map((c) => ({
      id: c.id,
      title: c.translations.find((x) => x.lang === "uz")?.title ?? c.translations[0]?.title ?? "",
      category: c.category,
      tier: c.tier,
      isPremium: c.isPremium,
      isDemo: c.isDemo,
      lessonsCount: c._count.lessons,
    }));
  }

  async updateCourse(id: string, dto: UpdateCourseDto) {
    const course = await this.repo.findCourse(id);
    if (!course) throw new NotFoundException("Kurs topilmadi");
    const updated = await this.repo.updateCourse(id, {
      moduleId: dto.moduleId ?? undefined,
      category: dto.category ?? undefined,
      order: dto.order ?? undefined,
      tier: dto.tier ?? undefined,
      isPremium: dto.isPremium ?? undefined,
      isDemo: dto.isDemo ?? undefined,
      isActive: dto.isActive ?? undefined,
    });
    return { id: updated.id, updated: true };
  }

  async softDeleteCourse(id: string) {
    const course = await this.repo.findCourse(id);
    if (!course) throw new NotFoundException("Kurs topilmadi");
    await this.repo.softDeleteCourse(id, new Date());
    return { id, deleted: true };
  }

  /** Mavjud kursga yangi dars qo'shadi — translations ichida ixtiyoriy stepsJson (interaktiv qadamlar). */
  async addLesson(courseId: string, dto: AddLessonDto) {
    const course = await this.repo.findCourse(courseId);
    if (!course) throw new NotFoundException("Kurs topilmadi");
    const lesson = await this.repo.createLesson(courseId, {
      order: dto.order ?? 0,
      tier: dto.tier ?? "free",
      translations: dto.translations,
    });
    return { id: lesson.id };
  }

  async updateLesson(id: string, dto: UpdateLessonDto) {
    const lesson = await this.repo.findLesson(id);
    if (!lesson) throw new NotFoundException("Dars topilmadi");
    await this.repo.updateLesson(id, {
      order: dto.order ?? undefined,
      tier: dto.tier ?? undefined,
      isActive: dto.isActive ?? undefined,
    });
    if (dto.translations) {
      for (const t of dto.translations) {
        await this.repo.upsertLessonTranslation(id, {
          lang: t.lang,
          title: t.title,
          body: t.body,
          stepsJson: t.stepsJson ?? null,
        });
      }
    }
    return { id, updated: true };
  }

  async softDeleteLesson(id: string) {
    const lesson = await this.repo.findLesson(id);
    if (!lesson) throw new NotFoundException("Dars topilmadi");
    await this.repo.softDeleteLesson(id, new Date());
    return { id, deleted: true };
  }
}
