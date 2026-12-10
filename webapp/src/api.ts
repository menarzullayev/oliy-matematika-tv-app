import type { ApiEnvelope, AuthResponse, UserDto } from "@malakapro/shared";
import type {
  AdminAddOptionDto,
  AdminAddQuestionDto,
  AdminAnalytics,
  AdminCollectionRow,
  AdminCreateCollectionDto,
  AdminCreateCourseDto,
  AdminCreateLiveTestDto,
  AdminCreateModuleDto,
  AdminCreateSimulatorDto,
  AdminCreateTestDto,
  AdminMutationResult,
  AdminPaymentRequest,
  AdminTestDetail,
  AdminUpdateCollectionDto,
  AdminUpdateCourseDto,
  AdminUpdateLiveTestDto,
  AdminUpdateModuleDto,
  AdminUpdateOptionDto,
  AdminUpdateQuestionDto,
  AdminUpdateSimulatorDto,
  AdminUpdateTestDto,
  AdminUpdateUserDto,
  AdminUserRow,
  AdminUsersList,
  AnswerResult,
  AttemptHistoryItem,
  AttemptReviewResult,
  AttemptStart,
  SimulatorAttemptHistoryItem,
  CertificateItem,
  CourseDetail,
  CourseListItem,
  DailyChallenge,
  DuelQueueResult,
  DuelResult,
  DuelStart,
  FileDownload,
  FinishResult,
  Leaderboard,
  LessonAttemptComplete,
  LessonAttemptStart,
  LessonDetail,
  LiveJoinResult,
  LiveTestDetail,
  LiveTestListItem,
  MaterialModuleDetail,
  MaterialModuleListItem,
  MaterialTopicDetail,
  PaymentInstructions,
  PaymentRequestCreated,
  PaymentRequestItem,
  ProfileStats,
  PracticeSummary,
  MistakesBank,
  AnnouncementItem,
  AdminAnnouncementRow,
  AdminModuleRow,
  AdminTopicRow,
  QuestsState,
  FreezeStatus,
  ActivityCalendar,
  PathData,
  MyGroup,
  GroupLeaderboardRow,
  ReferralInfo,
  SimulatorChoiceResult,
  SimulatorFinishResult,
  SimulatorListItem,
  PsychoInfo,
  PsychoFinishResult,
  SimulatorStart,
  SubscriptionStatus,
  TestCollectionDetail,
  TestCollectionListItem,
  TestListItem,
  TierInfo,
  UserLeaderboard,
  WeeklyPrize,
  WeeklyWinnerRow,
  PrizeSettingsDto,
  Readiness,
  WeakTopics,
} from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || "/api/v1";

// ─────────────── [FIX-3] Markaziy fetch: 401→refresh→retry + xato eventi ───────────────
// App.tsx `mp:api-error` (toast) va `mp:reauth` (qayta-login) eventlarini tinglaydi.
function emitError(msg: string): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("mp:api-error", { detail: msg }));
  }
}

let refreshing: Promise<boolean> | null = null;
async function tryRefresh(): Promise<boolean> {
  const rt = typeof localStorage !== "undefined" ? localStorage.getItem("refresh_token") : null;
  if (!rt) return false;
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: rt }),
    });
    if (!res.ok) return false;
    const json = (await res.json()) as ApiEnvelope<AuthResponse>;
    const data = json.data;
    if (data?.accessToken) {
      localStorage.setItem("access_token", data.accessToken);
      if (data.refreshToken) localStorage.setItem("refresh_token", data.refreshToken);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

interface ReqOpts {
  auth?: boolean; // default true — Authorization header + 401 refresh
  _retry?: boolean;
  blob?: boolean; // javob JSON konvert emas, fayl (T = Blob)
}

async function req<T>(path: string, init: RequestInit = {}, opts: ReqOpts = {}): Promise<T> {
  const useAuth = opts.auth !== false;
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (useAuth) {
    headers.Authorization = `Bearer ${localStorage.getItem("access_token") ?? ""}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    const msg = "Tarmoq xatosi — qayta urinib ko'ring";
    emitError(msg);
    throw new Error(msg);
  }

  // 401 → refresh (bir marta) → retry
  if (res.status === 401 && useAuth && !opts._retry) {
    const ok = await (refreshing ??= tryRefresh().finally(() => {
      refreshing = null;
    }));
    if (ok) return req<T>(path, init, { ...opts, _retry: true });
    // Refresh ishlamadi → majburiy qayta-login
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("mp:reauth"));
    const msg = "Sessiya muddati tugadi — qayta kirilmoqda…";
    emitError(msg);
    throw new Error(msg);
  }

  if (opts.blob && res.ok) return (await res.blob()) as T;
  const json = (await res.json().catch(() => ({}))) as ApiEnvelope<T> & { message?: string };
  if (!res.ok) {
    const raw = json.message;
    const msg = typeof raw === "string" ? raw : `Xato (${res.status})`;
    emitError(msg);
    throw new Error(msg);
  }
  return json.data;
}

const jsonPost = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// ─────────────── Auth ───────────────
export function login(initData: string): Promise<AuthResponse> {
  return req<AuthResponse>("/auth/login", jsonPost({ initData }), { auth: false });
}

export function getProfile(token: string): Promise<UserDto> {
  return req<UserDto>(
    "/user/profile",
    { headers: { Authorization: `Bearer ${token}` } },
    { auth: false },
  );
}

// ─────────────── Testlar (M1) ───────────────
export function getTests(lang: string): Promise<TestListItem[]> {
  return req<TestListItem[]>(`/tests?lang=${lang}`);
}
export function getTestCollections(lang: string): Promise<TestCollectionListItem[]> {
  return req<TestCollectionListItem[]>(`/test-collections?lang=${lang}`);
}
export function getTestCollection(id: string, lang: string): Promise<TestCollectionDetail> {
  return req<TestCollectionDetail>(`/test-collections/${id}?lang=${lang}`);
}
export function startAttempt(
  testId: string,
  lang: string,
  mode?: "practice",
): Promise<AttemptStart> {
  return req<AttemptStart>(
    "/attempts/start",
    jsonPost({ testId, lang, ...(mode ? { mode } : {}) }),
  );
}
/** [T2] Yakunlanmagan urinish (resume) — yo'q bo'lsa null */
export function getActiveAttempt(lang: string): Promise<AttemptStart | null> {
  return req<AttemptStart | null>(`/attempts/active?lang=${lang}`);
}
// [№22/25] Jamoa va liga
export function getMyGroup(): Promise<MyGroup> {
  return req<MyGroup>("/groups/me");
}
export function getGroupLeaderboard(): Promise<{ groups: GroupLeaderboardRow[] }> {
  return req<{ groups: GroupLeaderboardRow[] }>("/groups/leaderboard");
}
export function createGroup(name: string): Promise<{ id: string; name: string; code: string }> {
  return req<{ id: string; name: string; code: string }>("/groups", jsonPost({ name }));
}
export function joinGroup(
  code: string,
): Promise<{ id: string; name: string; code: string; joined?: boolean }> {
  return req<{ id: string; name: string; code: string; joined?: boolean }>(
    "/groups/join",
    jsonPost({ code }),
  );
}
export function leaveGroup(id: string): Promise<{ left: boolean }> {
  return req<{ left: boolean }>(`/groups/${id}/leave`, { method: "POST" });
}

// [№17] Tayyorgarlik yo'li
export function getPath(lang: string, moduleId?: string): Promise<PathData> {
  return req<PathData>(`/user/path?lang=${lang}${moduleId ? `&moduleId=${moduleId}` : ""}`);
}

// [№14] Bildirishnoma sozlamasi
export function getNotifyPref(): Promise<{ notifyOptOut: boolean }> {
  return req<{ notifyOptOut: boolean }>("/user/notify");
}
export function setNotifyPref(optOut: boolean): Promise<{ notifyOptOut: boolean }> {
  return req<{ notifyOptOut: boolean }>("/user/notify", {
    ...jsonPost({ optOut }),
    method: "PATCH",
  });
}

// [№15/20/23] Questlar, freeze, kalendar
export function getQuests(): Promise<QuestsState> {
  return req<QuestsState>("/user/quests");
}
export function claimQuests(): Promise<{ claimed: boolean; streak: number; bonusFreeze: boolean }> {
  return req<{ claimed: boolean; streak: number; bonusFreeze: boolean }>("/user/quests/claim", {
    method: "POST",
  });
}
export function getFreezeStatus(): Promise<FreezeStatus> {
  return req<FreezeStatus>("/user/freeze");
}
export function useFreeze(): Promise<{ frozen: string; source: string }> {
  return req<{ frozen: string; source: string }>("/user/freeze/use", { method: "POST" });
}
export function getActivityCalendar(): Promise<ActivityCalendar> {
  return req<ActivityCalendar>("/user/calendar");
}

// [T17/T30] Admin: modullar va mavzular
export function adminListModules(): Promise<AdminModuleRow[]> {
  return req<AdminModuleRow[]>("/admin/modules");
}
export function adminListTopics(moduleId?: string): Promise<AdminTopicRow[]> {
  return req<AdminTopicRow[]>(`/admin/topics${moduleId ? `?moduleId=${moduleId}` : ""}`);
}
export function adminCreateTopic(dto: {
  moduleId: string;
  translations: { lang: string; name: string }[];
}): Promise<{ id: string }> {
  return req<{ id: string }>("/admin/topics", jsonPost(dto));
}
export function adminDeleteTopic(id: string): Promise<{ id: string; deleted: boolean }> {
  return req<{ id: string; deleted: boolean }>(`/admin/topics/${id}`, { method: "DELETE" });
}

// [№21] E'lonlar
export function getAnnouncements(lang: string): Promise<AnnouncementItem[]> {
  return req<AnnouncementItem[]>(`/announcements?lang=${lang}`);
}
export function adminListAnnouncements(): Promise<AdminAnnouncementRow[]> {
  return req<AdminAnnouncementRow[]>("/admin/announcements");
}
export function adminCreateAnnouncement(dto: {
  order?: number;
  isActive?: boolean;
  translations: { lang: string; title: string; body?: string | null }[];
}): Promise<{ id: string }> {
  return req<{ id: string }>("/admin/announcements", jsonPost(dto));
}
export function adminUpdateAnnouncement(
  id: string,
  dto: {
    order?: number;
    isActive?: boolean;
    translations?: { lang: string; title: string; body?: string | null }[];
  },
): Promise<{ id: string; updated: boolean }> {
  return req<{ id: string; updated: boolean }>(`/admin/announcements/${id}`, {
    ...jsonPost(dto),
    method: "PATCH",
  });
}
export function adminDeleteAnnouncement(id: string): Promise<{ id: string; deleted: boolean }> {
  return req<{ id: string; deleted: boolean }>(`/admin/announcements/${id}`, { method: "DELETE" });
}

// [TF-4] Mashq markazi
export function getPracticeSummary(): Promise<PracticeSummary> {
  return req<PracticeSummary>("/practice/summary");
}
export function getPracticeMistakes(lang: string): Promise<MistakesBank> {
  return req<MistakesBank>(`/practice/mistakes?lang=${lang}`);
}
export function startMistakesPractice(lang: string): Promise<AttemptStart> {
  return req<AttemptStart>(`/practice/mistakes/start?lang=${lang}`, { method: "POST" });
}
export function startReviewSession(lang: string): Promise<AttemptStart> {
  return req<AttemptStart>(`/practice/review/start?lang=${lang}`, { method: "POST" });
}
export function submitAnswer(
  attemptId: string,
  questionId: string,
  optionId: string,
  lang = "uz",
): Promise<AnswerResult> {
  return req<AnswerResult>(
    `/attempts/${attemptId}/answer`,
    jsonPost({ questionId, optionId, lang }),
  );
}
export function finishAttempt(attemptId: string): Promise<FinishResult> {
  return req<FinishResult>(`/attempts/${attemptId}/finish`, { method: "POST" });
}
/** [T33] Natijani ulashish uchun server-tayyorlangan xabar ID'si */
export function shareAttemptResult(
  attemptId: string,
  lang: string,
): Promise<{ preparedMessageId: string }> {
  return req<{ preparedMessageId: string }>(`/attempts/${attemptId}/share?lang=${lang}`, {
    method: "POST",
  });
}
export function getAttemptReview(attemptId: string, lang: string): Promise<AttemptReviewResult> {
  return req<AttemptReviewResult>(`/attempts/${attemptId}/review?lang=${lang}`);
}

// ─────────────── Simulyator (M2) ───────────────
export function getSimulators(lang: string, mode = "sim"): Promise<SimulatorListItem[]> {
  return req<SimulatorListItem[]>(`/simulators?lang=${lang}&mode=${mode}`);
}
export function startSimulator(simulatorId: string, lang: string): Promise<SimulatorStart> {
  return req<SimulatorStart>("/simulator-attempts/start", jsonPost({ simulatorId, lang }));
}
export function submitChoice(
  attemptId: string,
  situationId: string,
  choiceId: string,
  lang: string,
): Promise<SimulatorChoiceResult> {
  return req<SimulatorChoiceResult>(
    `/simulator-attempts/${attemptId}/choice`,
    jsonPost({ situationId, choiceId, lang }),
  );
}
export function finishSimulator(attemptId: string, lang = "uz"): Promise<SimulatorFinishResult> {
  return req<SimulatorFinishResult>(`/simulator-attempts/${attemptId}/finish?lang=${lang}`, {
    method: "POST",
  });
}

// ─────────────── [psycho] Arxetip profil (mode=psycho) — start/choice bir xil, finish psycho-shakl ───────────────
export function getPsychoInfo(id: string, lang: string): Promise<PsychoInfo> {
  return req<PsychoInfo>(`/simulators/${id}?lang=${lang}`);
}
export function finishPsycho(attemptId: string, lang = "uz"): Promise<PsychoFinishResult> {
  return req<PsychoFinishResult>(`/simulator-attempts/${attemptId}/finish?lang=${lang}`, {
    method: "POST",
  });
}

// ─────────────── Kurs / Dars (M3) ───────────────
export function getCourses(lang: string): Promise<CourseListItem[]> {
  return req<CourseListItem[]>(`/courses?lang=${lang}`);
}
export function getCourse(courseId: string, lang: string): Promise<CourseDetail> {
  return req<CourseDetail>(`/courses/${courseId}?lang=${lang}`);
}
export function getLesson(lessonId: string, lang: string): Promise<LessonDetail> {
  return req<LessonDetail>(`/lessons/${lessonId}?lang=${lang}`);
}
export function startLesson(lessonId: string): Promise<LessonAttemptStart> {
  return req<LessonAttemptStart>("/lesson-attempts/start", jsonPost({ lessonId }));
}
export function completeLesson(attemptId: string): Promise<LessonAttemptComplete> {
  return req<LessonAttemptComplete>(`/lesson-attempts/${attemptId}/complete`, { method: "POST" });
}

// ─────────────── Live + Duel (M4) ───────────────
export function getLiveTests(lang: string): Promise<LiveTestListItem[]> {
  return req<LiveTestListItem[]>(`/live-tests?lang=${lang}`);
}
export function getLiveTest(id: string, lang: string): Promise<LiveTestDetail> {
  return req<LiveTestDetail>(`/live-tests/${id}?lang=${lang}`);
}
export function joinLiveTest(id: string): Promise<LiveJoinResult> {
  return req<LiveJoinResult>(`/live-tests/${id}/join`, { method: "POST" });
}
export function getLiveLeaderboard(id: string): Promise<Leaderboard> {
  return req<Leaderboard>(`/live-tests/${id}/leaderboard`);
}
export function startDuel(lang: string, liveTestId?: string): Promise<DuelStart> {
  return req<DuelStart>("/duels", jsonPost({ lang, liveTestId }));
}
export function finishDuel(duelId: string): Promise<DuelResult> {
  return req<DuelResult>(`/duels/${duelId}/finish`, { method: "POST" });
}
export function joinDuelQueue(lang: string): Promise<DuelQueueResult> {
  return req<DuelQueueResult>("/duels/queue", jsonPost({ lang }));
}
export function getDuelQueueStatus(lang: string): Promise<DuelQueueResult> {
  return req<DuelQueueResult>(`/duels/queue/status?lang=${lang}`);
}
export function leaveDuelQueue(): Promise<{ left: boolean }> {
  return req<{ left: boolean }>("/duels/queue", del());
}
// [P20] Duel tarixi + win-rate (retention)
export interface DuelHistory {
  items: {
    duelId: string;
    vsBot: boolean;
    opponentName: string;
    myScore: number;
    foeScore: number;
    outcome: "win" | "loss" | "draw";
    finishedAt: string;
  }[];
  stats: { total: number; wins: number; losses: number; draws: number; winRate: number };
}
export function getMyDuels(): Promise<DuelHistory> {
  return req<DuelHistory>("/duels");
}

// ─────────────── Materiallar (M5) ───────────────
export function getMaterials(lang: string): Promise<MaterialModuleListItem[]> {
  return req<MaterialModuleListItem[]>(`/material-modules?lang=${lang}`);
}
export function getMaterialModule(id: string, lang: string): Promise<MaterialModuleDetail> {
  return req<MaterialModuleDetail>(`/material-modules/${id}?lang=${lang}`);
}
export function getMaterialTopic(id: string, lang: string): Promise<MaterialTopicDetail> {
  return req<MaterialTopicDetail>(`/material-topics/${id}?lang=${lang}`);
}
export function getFileDownload(fileId: string): Promise<FileDownload> {
  return req<FileDownload>(`/files/${fileId}/download`);
}
// [gibrid] Telegram-yetkazish media'ni foydalanuvchi chatiga yuboradi (kanal a'zosi YOKI premium).
export function deliverFile(fileId: string): Promise<{ delivered: boolean }> {
  return req<{ delivered: boolean }>(`/files/${fileId}/deliver`, { method: "POST" });
}
export function fileStreamUrl(signedUrl: string): string {
  if (signedUrl.startsWith("/api/v1")) return signedUrl.replace("/api/v1", API_BASE);
  return signedUrl;
}

// ─────────────── Premium / To'lov (M6) ───────────────
export function getTiers(lang: string): Promise<TierInfo[]> {
  return req<TierInfo[]>(`/payment/tiers?lang=${lang}`);
}
export function getPaymentInstructions(tier: string, lang: string): Promise<PaymentInstructions> {
  return req<PaymentInstructions>(`/payment/instructions?tier=${tier}&lang=${lang}`);
}
export function getSubscriptionStatus(): Promise<SubscriptionStatus> {
  return req<SubscriptionStatus>("/payment/status");
}
export function submitPaymentRequest(dto: {
  tier: string;
  planCode?: string;
  promoCode?: string;
  base64?: string;
  ext?: string;
  mime?: string;
}): Promise<PaymentRequestCreated> {
  return req<PaymentRequestCreated>("/payment/requests", jsonPost(dto));
}
export function getMyPaymentRequests(): Promise<PaymentRequestItem[]> {
  return req<PaymentRequestItem[]>("/payment/requests");
}

// ─────────────── Sertifikat (M6) ───────────────
export function issueCertificate(attemptId?: string): Promise<CertificateItem> {
  return req<CertificateItem>("/certificates", jsonPost(attemptId ? { attemptId } : {}));
}
export function getMyCertificates(): Promise<CertificateItem[]> {
  return req<CertificateItem[]>("/certificates/mine");
}
export function verifyCertificate(code: string): Promise<{
  valid: boolean;
  code: string;
  title?: string;
  holder?: string;
  score?: number | null;
  issuedAt?: string;
  qrDataUrl?: string | null;
}> {
  return req(`/certificates/${encodeURIComponent(code)}/verify`, {}, { auth: false });
}

// ─────────────── Profil surati (server proxy, blob kesh) ───────────────
// Backend GET /users/:id/avatar Telegram Bot API'дан suratni o'zi yuklab proxy
// qiladi (BOT_TOKEN clientga chiqmaydi). Bu yerda blob URL sessiya keshi.
const avatarUrlCache = new Map<string, string | null>();
const avatarInflight = new Map<string, Promise<string | null>>();

/** Sinxron kesh-qarash — birinchi render flickersiz bo'lishi uchun. */
export function peekAvatarUrl(userId?: string | null): string | null {
  return userId ? (avatarUrlCache.get(userId) ?? null) : null;
}

/**
 * Profil suratini yuklaydi (auth bilan) va blob URL qaytaradi.
 * 404 ("surat yo'q/maxfiy") sessiya davomida keshlanadi; tarmoq/auth
 * xatolari keshlanmaydi — keyingi renderда qayta uriniladi.
 */
export function fetchAvatarUrl(userId: string): Promise<string | null> {
  if (avatarUrlCache.has(userId)) return Promise.resolve(avatarUrlCache.get(userId) ?? null);
  const inflight = avatarInflight.get(userId);
  if (inflight) return inflight;
  const p = (async (): Promise<string | null> => {
    try {
      const res = await fetch(`${API_BASE}/users/${userId}/avatar`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("access_token") ?? ""}` },
      });
      if (res.status === 404) {
        avatarUrlCache.set(userId, null);
        return null;
      }
      if (!res.ok) return null;
      const blob = await res.blob();
      if (blob.size === 0) return null;
      const url = URL.createObjectURL(blob);
      avatarUrlCache.set(userId, url);
      return url;
    } catch {
      return null;
    } finally {
      avatarInflight.delete(userId);
    }
  })();
  avatarInflight.set(userId, p);
  return p;
}

// ─────────────── Referral / Reyting / Profil (M6) ───────────────
export function getReferral(): Promise<ReferralInfo> {
  return req<ReferralInfo>("/user/referral");
}
export function claimReferral(code: string): Promise<{ claimed: boolean }> {
  return req("/referral/claim", jsonPost({ code }));
}
export function getLeaderboard(period: "week" | "all"): Promise<UserLeaderboard> {
  return req<UserLeaderboard>(`/leaderboard?period=${period}`);
}
// ─────────────── Haftalik mukofot (top-3 pul) ───────────────
export function getWeeklyPrize(): Promise<WeeklyPrize> {
  return req<WeeklyPrize>("/leaderboard/weekly-prize");
}
export function adminGetWinners(): Promise<WeeklyWinnerRow[]> {
  return req<WeeklyWinnerRow[]>("/admin/weekly-winners");
}
export function adminMarkWinner(
  id: string,
  status: "paid" | "rejected",
  note?: string,
): Promise<{ id: string; status: string }> {
  return req<{ id: string; status: string }>(
    `/admin/weekly-winners/${id}/mark`,
    jsonPost({ status, note }),
  );
}
export function adminGetPrizeSettings(): Promise<PrizeSettingsDto> {
  return req<PrizeSettingsDto>("/admin/prize-settings");
}
export function adminUpdatePrizeSettings(
  dto: Partial<PrizeSettingsDto>,
): Promise<PrizeSettingsDto> {
  return req<PrizeSettingsDto>("/admin/prize-settings", jsonPatch(dto));
}
export function getUserStats(): Promise<ProfileStats> {
  return req<ProfileStats>("/user/stats");
}
export function getDailyChallenge(): Promise<DailyChallenge> {
  return req<DailyChallenge>("/user/daily-challenge");
}
export function getUserCount(): Promise<{ count: number }> {
  return req<{ count: number }>("/user/count");
}
export function getWeakTopics(lang: string): Promise<WeakTopics> {
  return req<WeakTopics>(`/user/weak-topics?lang=${lang}`);
}
export function getReadiness(): Promise<Readiness> {
  return req<Readiness>("/user/readiness");
}
export function getExamDate(): Promise<{ date: string | null }> {
  return req<{ date: string | null }>("/user/exam-date");
}
export function setExamDate(date: string | null): Promise<{ date: string | null }> {
  return req<{ date: string | null }>("/user/exam-date", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ date }),
  });
}
/** Joriy foydalanuvchining aniq o'rni — top-N kesishidan mustaqil (server hisoblaydi). */
export function getMyRank(period: "week" | "all"): Promise<{ rank: number | null }> {
  return req(`/user/rank?period=${period}`);
}

// ─────────────── Urinishlar tarixi (backend mavjud: GET /attempts, /simulator-attempts) ───────────────
export function getMyAttempts(): Promise<AttemptHistoryItem[]> {
  return req<AttemptHistoryItem[]>("/attempts");
}
export function getMySimulatorAttempts(lang = "uz"): Promise<SimulatorAttemptHistoryItem[]> {
  return req<SimulatorAttemptHistoryItem[]>(`/simulator-attempts?lang=${lang}`);
}

// ─────────────── Admin panel (M7) ───────────────
export function getAdminAnalytics(): Promise<AdminAnalytics> {
  return req<AdminAnalytics>("/admin/analytics");
}
export function getAdminPaymentRequests(status?: string): Promise<AdminPaymentRequest[]> {
  const q = status ? `?status=${encodeURIComponent(status)}` : "";
  return req<AdminPaymentRequest[]>(`/admin/payment-requests${q}`);
}
export function getAdminReceipt(id: string): Promise<Blob> {
  return req<Blob>(`/admin/payment-requests/${id}/receipt`, {}, { blob: true });
}
export function reviewAdminPaymentRequest(
  id: string,
  status: "approved" | "rejected",
  note?: string,
): Promise<{ id: string; status: string }> {
  return req(`/admin/payment-requests/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, note }),
  });
}

// ─────────────── Admin content-CRUD (backend endpoint'lari MAVJUD, faqat ulanmagan edi) ───────────────
// Mavjud: tests(create/delete), simulators(create/update/delete), courses(create/update/delete),
// live-tests(create/update/delete), material-modules(create/update/delete).
// MAVJUD EMAS (fabrikatsiya qilinmaydi): foydalanuvchi CRUD, test update, alohida publish-toggle.
const jsonPatch = (body: unknown): RequestInit => ({
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const del = (): RequestInit => ({ method: "DELETE" });

export function adminCreateTest(dto: AdminCreateTestDto): Promise<AdminMutationResult> {
  return req<AdminMutationResult>("/admin/tests", jsonPost(dto));
}
export function adminGetTestDetail(id: string, lang = "uz"): Promise<AdminTestDetail> {
  return req<AdminTestDetail>(`/admin/tests/${id}?lang=${lang}`);
}
export function adminUpdateTest(id: string, dto: AdminUpdateTestDto): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/tests/${id}`, jsonPatch(dto));
}
export function adminDeleteTest(id: string): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/tests/${id}`, del());
}
export function adminAddQuestion(
  testId: string,
  dto: AdminAddQuestionDto,
): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/tests/${testId}/questions`, jsonPost(dto));
}
export function adminUpdateQuestion(
  id: string,
  dto: AdminUpdateQuestionDto,
): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/questions/${id}`, jsonPatch(dto));
}
export function adminDeleteQuestion(id: string): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/questions/${id}`, del());
}
export function adminAddOption(
  questionId: string,
  dto: AdminAddOptionDto,
): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/questions/${questionId}/options`, jsonPost(dto));
}
export function adminUpdateOption(
  id: string,
  dto: AdminUpdateOptionDto,
): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/options/${id}`, jsonPatch(dto));
}
export function adminDeleteOption(id: string): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/options/${id}`, del());
}

// ─────────────── Admin — Test to'plamlari ───────────────
export function adminCreateCollection(dto: AdminCreateCollectionDto): Promise<AdminMutationResult> {
  return req<AdminMutationResult>("/admin/test-collections", jsonPost(dto));
}
export function adminListCollections(): Promise<AdminCollectionRow[]> {
  return req<AdminCollectionRow[]>("/admin/test-collections");
}
export function adminUpdateCollection(
  id: string,
  dto: AdminUpdateCollectionDto,
): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/test-collections/${id}`, jsonPatch(dto));
}
export function adminDeleteCollection(id: string): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/test-collections/${id}`, del());
}

// ─────────────── Admin — Foydalanuvchilar ───────────────
export function adminListUsers(
  opts: { search?: string; role?: string; page?: number; pageSize?: number } = {},
): Promise<AdminUsersList> {
  const q = new URLSearchParams();
  if (opts.search) q.set("search", opts.search);
  if (opts.role) q.set("role", opts.role);
  if (opts.page) q.set("page", String(opts.page));
  if (opts.pageSize) q.set("pageSize", String(opts.pageSize));
  const qs = q.toString();
  return req<AdminUsersList>(`/admin/users${qs ? `?${qs}` : ""}`);
}
export function adminUpdateUser(id: string, dto: AdminUpdateUserDto): Promise<AdminUserRow> {
  return req<AdminUserRow>(`/admin/users/${id}`, jsonPatch(dto));
}

export function adminCreateSimulator(dto: AdminCreateSimulatorDto): Promise<AdminMutationResult> {
  return req<AdminMutationResult>("/admin/simulators", jsonPost(dto));
}
export function adminUpdateSimulator(
  id: string,
  dto: AdminUpdateSimulatorDto,
): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/simulators/${id}`, jsonPatch(dto));
}
export function adminDeleteSimulator(id: string): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/simulators/${id}`, del());
}
// [Y2] Simulyator SITUATSIYA muharriri (mavjud simga) — backend tayyor, klient yo'q edi.
export interface AdminSimSituation {
  id: string;
  order: number;
  content: string;
  choices: { id: string; order: number; text: string }[];
}
export function adminGetSimulatorDetail(
  id: string,
  lang = "uz",
): Promise<{ id: string; situations: AdminSimSituation[] }> {
  return req<{ id: string; situations: AdminSimSituation[] }>(
    `/admin/simulators/${id}/detail?lang=${lang}`,
  );
}
export function adminCreateSituation(
  simulatorId: string,
  dto: {
    order?: number;
    translations: { lang: string; content: string }[];
    choices: {
      statEffects?: Record<string, number>;
      translations: { lang: string; text: string }[];
    }[];
  },
): Promise<{ id: string; simulatorId: string; choiceCount: number }> {
  return req<{ id: string; simulatorId: string; choiceCount: number }>(
    `/admin/simulators/${simulatorId}/situations`,
    jsonPost(dto),
  );
}
export function adminDeleteSituation(id: string): Promise<{ id: string; deleted: boolean }> {
  return req<{ id: string; deleted: boolean }>(`/admin/situations/${id}`, del());
}
// [Y2] Kurs DARS muharriri (mavjud kursga)
export function adminAddLesson(
  courseId: string,
  dto: {
    order?: number;
    tier?: string;
    translations: { lang: string; title: string; body: string }[];
  },
): Promise<{ id: string }> {
  return req<{ id: string }>(`/admin/courses/${courseId}/lessons`, jsonPost(dto));
}
export function adminDeleteLesson(id: string): Promise<{ id: string; deleted: boolean }> {
  return req<{ id: string; deleted: boolean }>(`/admin/lessons/${id}`, del());
}

export function adminCreateCourse(dto: AdminCreateCourseDto): Promise<AdminMutationResult> {
  return req<AdminMutationResult>("/admin/courses", jsonPost(dto));
}
export function adminUpdateCourse(
  id: string,
  dto: AdminUpdateCourseDto,
): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/courses/${id}`, jsonPatch(dto));
}
export function adminDeleteCourse(id: string): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/courses/${id}`, del());
}

export function adminCreateMaterialModule(dto: AdminCreateModuleDto): Promise<AdminMutationResult> {
  return req<AdminMutationResult>("/admin/material-modules", jsonPost(dto));
}
export function adminUpdateMaterialModule(
  id: string,
  dto: AdminUpdateModuleDto,
): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/material-modules/${id}`, jsonPatch(dto));
}
export function adminDeleteMaterialModule(id: string): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/material-modules/${id}`, del());
}
// [A3/Y2] Material MAVZU + FAYL yozish qatlami — server endpointlari tayyor edi,
// klient chaqiruvchisi yo'q edi (orfan). Endi admin modulga mavzu qo'shadi va
// mavzuga fayl yuklaydi (base64).
export function adminCreateMaterialTopic(
  moduleId: string,
  dto: { order?: number; translations: { lang: string; name: string }[] },
): Promise<{ id: string; moduleId: string }> {
  return req<{ id: string; moduleId: string }>(
    `/admin/material-modules/${moduleId}/topics`,
    jsonPost(dto),
  );
}
export function adminDeleteMaterialTopic(id: string): Promise<{ id: string; deleted: boolean }> {
  return req<{ id: string; deleted: boolean }>(`/admin/material-topics/${id}`, del());
}
export function adminUploadMaterialFile(
  topicId: string,
  dto: {
    type: string;
    ext?: string;
    mime?: string;
    base64: string;
    order?: number;
    translations: { lang: string; name: string }[];
  },
): Promise<{ id: string; topicId: string; type: string; sizeBytes: number }> {
  return req<{ id: string; topicId: string; type: string; sizeBytes: number }>(
    `/admin/materials/${topicId}/upload`,
    jsonPost(dto),
  );
}
// [gibrid] Telegram file_id ro'yxatga olish (katta video/media — o'z serverimizda emas)
export function adminRegisterTelegram(
  topicId: string,
  dto: {
    type: string; // video | audio | image
    fileId: string;
    gate?: string; // channel (default) | tier
    mime?: string;
    order?: number;
    translations: { lang: string; name: string }[];
  },
): Promise<{ id: string; topicId: string; type: string; deliverVia: string; gate: string }> {
  return req<{ id: string; topicId: string; type: string; deliverVia: string; gate: string }>(
    `/admin/materials/${topicId}/register-telegram`,
    jsonPost(dto),
  );
}
export function adminDeleteMaterialFile(id: string): Promise<{ id: string; deleted: boolean }> {
  return req<{ id: string; deleted: boolean }>(`/admin/material-files/${id}`, del());
}

export function adminCreateLiveTest(dto: AdminCreateLiveTestDto): Promise<AdminMutationResult> {
  return req<AdminMutationResult>("/admin/live-tests", jsonPost(dto));
}
export function adminUpdateLiveTest(
  id: string,
  dto: AdminUpdateLiveTestDto,
): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/live-tests/${id}`, jsonPatch(dto));
}
export function adminDeleteLiveTest(id: string): Promise<AdminMutationResult> {
  return req<AdminMutationResult>(`/admin/live-tests/${id}`, del());
}

export function apiUrl(path: string): string {
  if (path.startsWith("/api/v1")) return path.replace("/api/v1", API_BASE);
  return path;
}

// ─────────────── Asboblar: solver / kutubxona / imtihon savollari / rasmiy kanallar ───────────────
export interface SolveOutcome {
  status: "solved" | "not_a_problem" | "check_unsupported" | "unreadable";
  solution?: { steps: string[]; finalAnswer: string; topic: string | null };
  verified?: boolean;
}
export function solveImage(imageBase64: string, lang: string): Promise<SolveOutcome> {
  return req<SolveOutcome>("/solver/solve", jsonPost({ imageBase64, lang }));
}
export interface LibraryProblem {
  id: string;
  topic: string;
  statement: string;
  steps: string[];
  finalAnswer: string;
}
export function searchLibrary(q: string): Promise<LibraryProblem[]> {
  return req<LibraryProblem[]>(`/library/problems?q=${encodeURIComponent(q)}`);
}
export interface ApprovedExamQuestion {
  id: string;
  examName: string;
  text: string;
}
export function getApprovedExamQuestions(): Promise<ApprovedExamQuestion[]> {
  return req<ApprovedExamQuestion[]>("/exam-reports/approved");
}
export function submitExamQuestion(
  examName: string,
  text: string,
): Promise<{ id: string; status: string }> {
  return req<{ id: string; status: string }>("/exam-reports", jsonPost({ examName, text }));
}
export interface OfficialAsset {
  kind: string;
  handle: string;
  title: string;
}
export function getOfficialAssets(): Promise<OfficialAsset[]> {
  return req<OfficialAsset[]>("/brand/official");
}
export type VerifyHandleResult =
  | { status: "official"; kind: string; title: string }
  | { status: "not_listed" }
  | { status: "invalid" };
export function verifyOfficialHandle(handle: string): Promise<VerifyHandleResult> {
  return req<VerifyHandleResult>(`/brand/verify?handle=${encodeURIComponent(handle)}`);
}

// ─────────────── Narx dvigateli (REQ-003) ───────────────
export interface PricingPlanPublic {
  code: string;
  kind: string;
  name: string;
  description: string;
  amount: number;
  durationDays: number | null;
  tier: string;
}
export function getPricingPlans(): Promise<PricingPlanPublic[]> {
  return req<PricingPlanPublic[]>("/pricing/plans");
}
export interface PlanQuote {
  plan: string;
  listPrice: number;
  discount: number;
  finalPrice: number;
  appliedPromo: string | null;
  promoNote: string | null;
  durationDays: number | null;
  tier: string;
}
export function quotePlan(code: string, promoCode?: string): Promise<PlanQuote> {
  return req<PlanQuote>(
    `/pricing/plans/${encodeURIComponent(code)}/quote`,
    jsonPost({ ...(promoCode ? { promoCode } : {}) }),
  );
}

/** Admin asboblari uchun umumiy chaqiruv (server RBAC/whitelist majburlaydi). */
export function adminCall<T>(
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  body?: unknown,
): Promise<T> {
  return req<T>(
    path,
    body === undefined
      ? { method }
      : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
}
