/**
 * Paywall rules for lessons (B1/Y1). Pure: no framework, database or Prisma imports.
 * A lesson needs premium when its own tier is not free, or when its course is paid (premium or a tier other than free/demo)
 * and not a demo course.
 */
export function lessonRequiresPremium(
  lesson: { tier: string },
  course: { isPremium: boolean; isDemo: boolean; tier: string } | null,
): boolean {
  return (
    lesson.tier !== "free" ||
    (!!course &&
      !course.isDemo &&
      (course.isPremium || (course.tier !== "free" && course.tier !== "demo")))
  );
}

/** Premium access: premium flag, or the admin and superadmin roles. */
export function hasPremiumAccess(user: { isPremium: boolean; role: string } | null): boolean {
  return user?.role === "admin" || user?.role === "superadmin" || user?.isPremium === true;
}
