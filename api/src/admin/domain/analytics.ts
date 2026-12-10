/**
 * Analitika/KPI agregatsiyasi — sof funksiyalar (test qilinadigan).
 * Prisma count/sum natijalarini bir "dashboard" konvertiga jamlaydi.
 * Hech qanday DB/IO yo'q — barcha kirishlar oddiy sonlar/massivlar.
 */

export interface AttemptStatRow {
  status: string; // "completed" | "in_progress" | ...
}

export interface PaymentRow {
  status: string; // "pending" | "approved" | "rejected"
  amount: number; // so'm
}

export interface AnalyticsInput {
  totalUsers: number;
  premiumUsers: number;
  attempts: AttemptStatRow[];
  simulatorAttempts: AttemptStatRow[];
  lessonAttempts: AttemptStatRow[];
  paymentRequests: PaymentRow[];
  certificates: number;
  liveParticipations: number;
  duels: number;
}

export interface ModuleUsage {
  tests: { started: number; completed: number };
  simulators: { started: number; completed: number };
  lessons: { started: number; completed: number };
  live: number;
  duels: number;
}

export interface AnalyticsResult {
  users: {
    total: number;
    premium: number;
    free: number;
    conversionPercent: number; // premium / total * 100
  };
  attempts: {
    total: number;
    completed: number;
    completionPercent: number;
  };
  payments: {
    pending: number;
    approved: number;
    rejected: number;
    revenue: number; // faqat tasdiqlangan so'rovlar summasi
  };
  certificates: number;
  moduleUsage: ModuleUsage;
}

function countCompleted(rows: AttemptStatRow[]): { started: number; completed: number } {
  const completed = rows.filter((r) => r.status === "completed").length;
  return { started: rows.length, completed };
}

function pct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}

/**
 * Xom hisoblardan KPI dashboard'ini yig'adi. Sof — determinstik.
 * Daromad = faqat `status === "approved"` bo'lgan to'lov so'rovlari summasi.
 */
export function buildAnalytics(input: AnalyticsInput): AnalyticsResult {
  const tests = countCompleted(input.attempts);
  const simulators = countCompleted(input.simulatorAttempts);
  const lessons = countCompleted(input.lessonAttempts);

  const totalAttempts = tests.started + simulators.started + lessons.started;
  const totalCompleted = tests.completed + simulators.completed + lessons.completed;

  const pending = input.paymentRequests.filter((p) => p.status === "pending").length;
  const approved = input.paymentRequests.filter((p) => p.status === "approved");
  const rejected = input.paymentRequests.filter((p) => p.status === "rejected").length;
  const revenue = approved.reduce((s, p) => s + (p.amount || 0), 0);

  const free = Math.max(0, input.totalUsers - input.premiumUsers);

  return {
    users: {
      total: input.totalUsers,
      premium: input.premiumUsers,
      free,
      conversionPercent: pct(input.premiumUsers, input.totalUsers),
    },
    attempts: {
      total: totalAttempts,
      completed: totalCompleted,
      completionPercent: pct(totalCompleted, totalAttempts),
    },
    payments: {
      pending,
      approved: approved.length,
      rejected,
      revenue,
    },
    certificates: input.certificates,
    moduleUsage: {
      tests,
      simulators,
      lessons,
      live: input.liveParticipations,
      duels: input.duels,
    },
  };
}
