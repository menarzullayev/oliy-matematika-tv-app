/** Port of the admin courses and their lessons (one method per query of the old code). */

export const ADMIN_COURSES_REPOSITORY = Symbol("ADMIN_COURSES_REPOSITORY");

export interface CourseInput {
  moduleId: string | null;
  category: string;
  order: number;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  translations: { lang: string; title: string; description?: string | null }[];
  lessons: {
    order: number;
    tier: string;
    translations: { lang: string; title: string; body: string }[];
  }[];
}

export interface CourseUpdate {
  moduleId?: string;
  category?: string;
  order?: number;
  tier?: string;
  isPremium?: boolean;
  isDemo?: boolean;
  isActive?: boolean;
}

export interface CourseListRow {
  id: string;
  category: string;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  translations: { lang: string; title: string }[];
  _count: { lessons: number };
}

export interface LessonTranslationValues {
  lang: string;
  title: string;
  body: string;
  stepsJson: string | null;
}

export interface LessonUpdate {
  order?: number;
  tier?: string;
  isActive?: boolean;
}

export interface AdminCoursesRepository {
  createCourse(input: CourseInput): Promise<{ id: string; lessonsCount: number }>;
  listCourses(): Promise<CourseListRow[]>;
  findCourse(id: string): Promise<{ id: string } | null>;
  updateCourse(id: string, data: CourseUpdate): Promise<{ id: string }>;
  softDeleteCourse(id: string, deletedAt: Date): Promise<void>;
  createLesson(
    courseId: string,
    input: {
      order: number;
      tier: string;
      translations: { lang: string; title: string; body: string }[];
    },
  ): Promise<{ id: string }>;
  findLesson(id: string): Promise<{ id: string } | null>;
  updateLesson(id: string, data: LessonUpdate): Promise<void>;
  upsertLessonTranslation(lessonId: string, t: LessonTranslationValues): Promise<void>;
  softDeleteLesson(id: string, deletedAt: Date): Promise<void>;
}
