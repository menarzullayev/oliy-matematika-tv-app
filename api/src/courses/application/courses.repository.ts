/** Port of the courses feature (courses, lessons, lesson attempts and the user's access). The Prisma adapter is bound in courses.module.ts. */
export const COURSES_REPOSITORY = Symbol("COURSES_REPOSITORY");

export interface LessonRow {
  id: string;
  courseId: string | null;
  tier: string;
  order: number;
  isDeleted: boolean;
  isActive: boolean;
}

export interface LessonAttemptRow {
  id: string;
  userId: string;
  lessonId: string;
  status: string;
  progressPercent: number;
  startedAt: Date;
  finishedAt: Date | null;
}

export interface CourseListRow {
  id: string;
  category: string;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  translations: { lang: string; title: string; description: string | null }[];
  lessons: { id: string }[];
}

export interface CoursesRepository {
  /** course.findUnique by id: the paywall fields only. */
  findCourseAccess(
    courseId: string,
  ): Promise<{ isPremium: boolean; isDemo: boolean; tier: string } | null>;
  /** Active, not deleted courses with translations and their active lessons (ids), oldest order first. */
  listActiveWithLessonIds(): Promise<CourseListRow[]>;
  /** Same filter as above, lessons (ids) only. */
  listActiveLessonIds(): Promise<{ id: string; lessons: { id: string }[] }[]>;
  /** One course (not deleted; isActive not checked, as today) with translations and its active lessons with translations. */
  findDetail(id: string): Promise<
    | (Omit<CourseListRow, "lessons"> & {
        lessons: {
          id: string;
          order: number;
          tier: string;
          translations: { lang: string; title: string }[];
        }[];
      })
    | null
  >;
  findLessonWithTranslations(id: string): Promise<
    | (LessonRow & {
        translations: { lang: string; title: string; body: string; stepsJson: string | null }[];
      })
    | null
  >;
  findLessonNotDeleted(id: string): Promise<LessonRow | null>;
  findLessonAttempt(userId: string, lessonId: string): Promise<LessonAttemptRow | null>;
  /** One upsert statement on the unique (userId, lessonId) key. */
  upsertInProgress(userId: string, lessonId: string): Promise<LessonAttemptRow>;
  findLessonAttemptById(attemptId: string): Promise<LessonAttemptRow | null>;
  /** Sets completed, progressPercent 100 and finishedAt. The status guard stays in the service. */
  markLessonCompleted(attemptId: string, finishedAt: Date): Promise<LessonAttemptRow>;
  completedLessonIdsInCourse(userId: string, courseId: string): Promise<string[]>;
  completedLessonIdsIn(userId: string, lessonIds: string[]): Promise<string[]>;
  findUserAccess(userId: string): Promise<{ isPremium: boolean; role: string } | null>;
}
