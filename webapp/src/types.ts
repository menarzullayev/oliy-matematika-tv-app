export interface TestListItem {
  id: string;
  title: string;
  timeLimit: number;
  tier: string;
  isDemo: boolean;
  kind: string;
  /** [T30] zaif-mavzu → modul filtri */
  moduleId: string | null;
  questionCount: number;
}

// ─────────────── Test to'plamlari (Collections) ───────────────
export interface TestCollectionListItem {
  id: string;
  title: string;
  description: string;
  testCount: number;
}
export interface TestCollectionDetail {
  id: string;
  title: string;
  description: string;
  tests: TestListItem[];
}
export interface AdminCollectionRow {
  id: string;
  title: string;
  testCount: number;
  isActive: boolean;
}
export interface AdminCreateCollectionDto {
  order?: number;
  translations: { lang: string; title: string; description?: string }[];
  testIds?: string[];
}
export interface AdminUpdateCollectionDto {
  order?: number;
  isActive?: boolean;
  testIds?: string[];
}

export interface Option {
  id: string;
  text: string;
  order: number;
}

export interface Question {
  id: string;
  content: string;
  points: number;
  order: number;
  type: string;
  options: Option[];
}

export interface AttemptStart {
  attemptId: string;
  startedAt: string;
  /** [T1/T3] server-rasmiy deadline (timeLimit yo'q testda null) */
  deadlineAt: string | null;
  /** [T3] client soat-skew korreksiyasi uchun server vaqti */
  serverNow: string;
  /** [T12] mashq sessiyalari uchun */
  kind?: string;
  /** [T13] CBT (imtihon-sim): false — to'g'rilik yakungacha yashirin, javob o'zgartiriladi */
  revealAnswers?: boolean;
  /** [T2] resume: oldin berilgan javoblar (submit paytida oshkor bo'lgan isCorrect bilan) */
  resumed?: boolean;
  /** [T13] CBT resume'da isCorrect null (yakungacha yashirin) */
  answers?: { questionId: string; optionId: string; isCorrect: boolean | null }[];
  id: string;
  title: string;
  timeLimit: number;
  questions: Question[];
}

export interface AnswerResult {
  /** [T13] CBT rejimida null — to'g'rilik yakungacha oshkor qilinmaydi */
  isCorrect: boolean | null;
  /** [T10] mashq rejimlarida javob izohi (bo'lsa) */
  explanation?: string | null;
  /** [T1] deadline o'tgan — javob qabul qilinmadi, urinish serverda yakunlangan */
  expired?: boolean;
}

export interface FinishResult {
  attemptId: string;
  /** [T29] qayta urinish CTA uchun */
  testId: string | null;
  /** [T12] mashq natijasi verdiktsiz ko'rsatiladi */
  kind: string;
  score: number;
  total: number;
  percentage: number;
  /** [T16] server-hisoblangan: javob berilmagan savollar soni */
  skipped: number;
  /** [T16] server-rasmiy o'tdi/o'tmadi (passThreshold asosida) */
  passed: boolean;
  passThreshold: number;
  /** [T16] sertifikatga yaroqlilik (server bilan bir manba) */
  certEligible: boolean;
  /** [T32] sertifikat chegarasi (%) — near-miss undovi uchun */
  certThreshold: number;
  /** [T19] oldingi haqiqiy urinish foizi (birinchi urinishda halol null) */
  previousPercentage: number | null;
  status: string;
}

// ─────────────── Simulyator (M2) ───────────────
export interface StatDef {
  key: string;
  label?: string;
  color?: string;
  initial: number;
}

export interface SimulatorListItem {
  id: string;
  name: string;
  description: string;
  tier: string;
  isDemo: boolean;
  color: string | null;
  passPercent: number;
  stats: StatDef[];
  ranksCount: number; // [P9] daraja soni real (server beradi — 5 hardcode o'rniga)
  situationCount: number;
  mode?: string; // "sim" | "psycho" — admin ro'yxatда ajratish uchun
  archetypesCount?: number; // [psycho] arxetiplar soni
}

export interface SimChoice {
  id: string;
  text: string;
  order: number;
}

export interface Situation {
  id: string;
  order: number;
  index: number;
  content: string;
  choices: SimChoice[];
}

export type StatMap = Record<string, number>;

export interface SimulatorStart {
  attemptId: string;
  startedAt: string;
  stats: StatMap;
  statDefs: StatDef[];
  situation: Situation | null;
  index: number;
  total: number;
  done: boolean;
}

export interface SimulatorChoiceResult {
  stats: StatMap;
  situation: Situation | null;
  index: number;
  total: number;
  done: boolean;
}

export interface SimulatorRank {
  name: string;
  emoji: string;
  desc: string;
}

export interface SimulatorFinishResult {
  attemptId: string;
  stats: StatMap;
  statDefs?: StatDef[]; // [FIX-7] stat kalitlari uchun lokalizatsiyalangan yorliqlar
  score: number;
  rank: SimulatorRank | null;
  status: string;
}

// ─────────────── [psycho] Arxetip profil (mode=psycho — ballsiz) ───────────────
export interface Archetype {
  key: string;
  name: string;
  emoji: string;
  desc: string;
  strengths: string;
  growth: string;
}
export interface ArchetypePreview {
  key: string;
  name: string;
  emoji: string;
  desc: string;
}
// GET /simulators/:id (psycho) — intro uchun
export interface PsychoInfo {
  id: string;
  mode: string;
  name: string;
  introText: string;
  description: string;
  situationCount: number;
  archetypes: ArchetypePreview[];
}
// POST /simulator-attempts/:id/finish (psycho) — natija
export interface PsychoFinishResult {
  attemptId: string;
  mode: "psycho";
  traits: StatMap;
  statDefs?: StatDef[];
  archetype: Archetype | null;
  status: string;
}

// ─────────────── Kurs / Dars (M3) ───────────────
export interface CourseListItem {
  id: string;
  title: string;
  description: string;
  category: string;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  lessonsCount: number;
  completedCount: number;
  percentage: number;
}

export interface CourseLessonRef {
  id: string;
  title: string;
  order: number;
  tier: string;
  completed: boolean;
}

export interface CourseDetail {
  id: string;
  title: string;
  description: string;
  category: string;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  lessonsCount: number;
  lessons: CourseLessonRef[];
}

// ─────────────── Dars interaktiv qadamlari (ixtiyoriy — admin JSON orqali yozadi) ───────────────
export type LessonBlock =
  | { type: "p"; text: string }
  | { type: "quote"; text: string }
  | { type: "label"; text: string }
  | { type: "call"; n: string; title: string; text: string }
  | { type: "cards"; items: { title: string; sub: string }[] }
  | { type: "acc"; items: { n: string; title: string; body: string }[] };

export interface LessonLearnStep {
  k: "l";
  t: string;
  blocks: LessonBlock[];
}
export interface LessonChoiceStep {
  k: "c";
  t: string;
  sit: string;
  q: string;
  opts: { text: string; ok: boolean }[];
  fb: string;
}
export interface LessonMatchStep {
  k: "m";
  t: string;
  prompt: string;
  left: string[];
  right: { key: string; label: string }[];
  ans: Record<number, string>;
  fb: string[];
}
export interface LessonOrderStep {
  k: "o";
  t: string;
  prompt: string;
  items: { key: string; label: string }[];
  ans: string[];
  expl: { key: string; title: string; body: string }[];
}
export type LessonStep = LessonLearnStep | LessonChoiceStep | LessonMatchStep | LessonOrderStep;

export interface LessonDetail {
  id: string;
  courseId: string;
  title: string;
  body: string;
  steps?: LessonStep[]; // ixtiyoriy real strukturaviy qadamlar (bo'lsa — 1:1 render)
  order: number;
  tier: string;
  status: string | null;
  progressPercent: number;
}

export interface LessonAttemptStart {
  attemptId: string;
  lessonId: string;
  status: string;
  progressPercent: number;
  startedAt: string;
}

export interface LessonAttemptComplete {
  attemptId: string;
  lessonId: string;
  status: string;
  progressPercent: number;
  finishedAt: string;
}

// ─────────────── Live + Duel (M4) ───────────────
export interface LiveTestListItem {
  id: string;
  name: string;
  description: string;
  scheduledTime: string | null;
  timeLimitMinutes: number;
  basePoints: number;
  tier: string;
  isPremium: boolean;
  questionCount: number;
  perQuestionSeconds: number | null;
  sessionStatus: string | null; // real server holati: scheduled|active|finished|null
  participantCount: number; // real (LiveParticipant sonidan)
}

export interface LiveQuestionOption {
  id: string;
  text: string;
  order: number;
}

export interface LiveQuestion {
  id: string;
  content: string;
  points: number;
  type?: string; // multi_select bo'lsa bir nechta variant tanlanadi
  options: LiveQuestionOption[];
}

export interface LiveTestDetail {
  id: string;
  name: string;
  description: string;
  scheduledTime: string | null;
  timeLimitMinutes: number;
  perQuestionSeconds: number | null;
  basePoints: number;
  tier: string;
  isPremium: boolean;
  sessionStatus: string | null;
  participantCount: number;
  questions: LiveQuestion[];
}

export interface LiveJoinResult {
  sessionId: string;
  liveTestId: string;
  status: string;
  participantId: string;
  score: number;
  isCompleted: boolean;
}

export interface LiveAnswerResult {
  isCorrect: boolean;
  score: number;
  questionId?: string; // [FIX-6] javob korrelatsiyasi — eskirgan natijani rad etish
  duplicate?: boolean; // [FIX-6] takroriy javob (server idempotent)
  timedOut?: boolean; // per-savol deadline o'tgan (to'g'ri bo'lsa ham ball berilmagan)
}

export interface LeaderboardRow {
  userId: string;
  fullName?: string;
  score: number;
  isCompleted?: boolean;
  rank: number;
}

export interface Leaderboard {
  sessionId: string | null;
  status: string | null;
  leaderboard: LeaderboardRow[];
}

export interface DuelStart {
  duelId: string;
  vsBot: boolean;
  opponentId: string | null;
  opponentName?: string | null;
  status: string;
  basePoints: number;
  questions: LiveQuestion[];
}

export interface DuelAnswerResult {
  isCorrect: boolean;
  score: number;
}

export type DuelQueueResult =
  { matched: true; duel: DuelStart } | { matched: false; queued: boolean };

export interface DuelResult {
  duelId: string;
  status: string;
  vsBot: boolean;
  score1: number;
  score2: number;
  user1: { id: string | null; fullName: string };
  user2: { id: string | null; fullName: string };
  winner: "user1" | "user2" | "draw";
}

// ─────────────── Materiallar (M5) ───────────────
export interface MaterialModuleListItem {
  id: string;
  name: string;
  description: string;
  category: string;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  topicsCount: number;
  filesCount: number;
  hasAccess: boolean;
}

export interface MaterialTopicRef {
  id: string;
  name: string;
  order: number;
  filesCount: number;
}

export interface MaterialModuleDetail {
  id: string;
  name: string;
  description: string;
  category: string;
  tier: string;
  isPremium: boolean;
  isDemo: boolean;
  hasAccess: boolean;
  topicsCount: number;
  topics: MaterialTopicRef[];
}

export interface MaterialFileRef {
  id: string;
  name: string;
  type: string; // pdf | audio | video | image
  sizeBytes: number;
  order: number;
  available?: boolean; // [A2] fayl fizik yuklanganmi (storageKey/file_id bo'sh emas)
  deliverVia?: string; // http (stream) | telegram (bot sendVideo)
  gate?: string; // tier | channel
  hasAccess?: boolean; // [gibrid] per-fayl kirish (kanal-gated uchun)
  downloadUrl: string | null;
}

export interface MaterialTopicDetail {
  id: string;
  moduleId: string;
  name: string;
  order: number;
  hasAccess: boolean;
  files: MaterialFileRef[];
}

export interface FileDownload {
  fileId: string;
  type: string;
  sizeBytes: number;
  url: string;
  expiresIn: number;
}

// ─────────────── Premium / To'lov / Sertifikat / Referral (M6) ───────────────
export interface TierInfo {
  tier: string;
  name: string;
  price: number;
  features: string[];
}

export interface PaymentInstructions {
  tier: string;
  tierName?: string; // [FIX-7] lokalizatsiyalangan tarif nomi
  method: string;
  awaitingReceipt: boolean;
  instructions: {
    method: string;
    cardNumber?: string;
    cardHolder?: string;
    instructions?: string;
    amount: number;
  };
}

export interface PaymentRequestItem {
  id: string;
  tier: string;
  amount: number;
  status: string;
  note?: string | null;
  hasReceipt: boolean;
  createdAt: string;
  reviewedAt?: string | null;
}

export interface PaymentRequestCreated {
  id: string;
  tier: string;
  amount: number;
  status: string;
  hasReceipt: boolean;
  createdAt: string;
}

export interface SubscriptionStatus {
  isPremium: boolean;
  tier: string;
  expiresAt: string | null;
  status: string;
}

export interface CertificateItem {
  id: string;
  code: string;
  title: string;
  holder: string;
  score: number | null;
  issuedAt: string;
  attemptId: string | null;
  hasPdf: boolean;
  pdfUrl: string | null;
  verifyPath: string;
  qrDataUrl: string | null; // real skanerlanadigan QR (data:image/png;base64)
}

// №16: GET /user/weak-topics — modul kesimida zaif mavzular (real AnswerLog agregatsiyasi)
export interface WeakTopic {
  moduleId: string;
  name: string;
  accuracy: number;
  answered: number;
}
export interface WeakTopics {
  ready: boolean;
  minAnswers: number;
  topics: WeakTopic[];
}

// №19: GET /user/readiness — faoliyat-agregat (prognoz emas), ochiq formula
export interface Readiness {
  ready: boolean;
  score?: number;
  accuracy?: number;
  coveragePct?: number;
  modulesCovered?: number;
  modulesTotal?: number;
  minTests: number;
  testsCompleted: number;
}

export interface ReferralInfo {
  code: string;
  link: string;
  count: number;
  rewardDays: number;
}

export interface ProfileStats {
  testsCompleted: number;
  avgPercent: number;
  bestPercent: number;
  simulatorsCompleted: number;
  lessonsCompleted: number;
  certificates: number;
  streak: number; // real ketma-ket faoliyat kunlari (server derived)
}

export interface DailyChallenge {
  completedToday: number;
  target: number;
  done: boolean;
}

export interface UserLeaderboardRow {
  userId: string;
  fullName?: string;
  totalScore: number;
  rank: number;
}

export interface UserLeaderboard {
  period: string;
  leaderboard: UserLeaderboardRow[];
}

// ─────────────── Haftalik mukofot (top-3 pul) ───────────────
export interface WeeklyPrizeEntry {
  rank: number;
  userId: string;
  fullName: string;
  score: number;
  refCount: number;
  testPoints: number;
}
export interface WeeklyPrize {
  enabled: boolean;
  prizes: number[]; // [prize1, prize2, prize3]
  weekStart: string;
  weekEnd: string;
  leaderboard: WeeklyPrizeEntry[];
  myRank: number | null;
  myScore: number;
}
export interface WeeklyWinnerRow {
  id: string;
  weekStart: string;
  rank: number;
  fullName: string;
  telegramId: string;
  username: string | null;
  score: number;
  refCount: number;
  testPoints: number;
  prizeAmount: number;
  status: string; // pending | paid | rejected
  note: string | null;
  paidAt: string | null;
}
export interface PrizeSettingsDto {
  enabled: boolean;
  prize1: number;
  prize2: number;
  prize3: number;
  refWeight: number;
  testWeight: number;
  refCapWeekly: number;
  testCapWeekly: number;
  activeTests: number;
  passPercent: number;
}

// ─────────────── Admin panel (M7 · MP-081) ───────────────
export interface AdminAnalytics {
  users: { total: number; premium: number; free: number; conversionPercent: number };
  attempts: { total: number; completed: number; completionPercent: number };
  payments: { pending: number; approved: number; rejected: number; revenue: number };
  certificates: number;
  moduleUsage: {
    tests: { started: number; completed: number };
    simulators: { started: number; completed: number };
    lessons: { started: number; completed: number };
    live: number;
    duels: number;
  };
}

export interface AdminPaymentRequest {
  id: string;
  userId: string;
  userName: string;
  username: string | null;
  tier: string;
  amount: number;
  method: string;
  status: string;
  note: string | null;
  hasReceipt: boolean;
  createdAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
}

// ─────────────── Urinishlar tarixi (attempts) ───────────────
// GET /attempts (backend: TestsService.myAttempts)
export interface AttemptHistoryItem {
  attemptId: string;
  /** [T12] mashq qatorlarini belgilash uchun */
  kind: string;
  testTitle: string;
  score: number;
  total: number;
  percentage: number;
  status: string;
  startedAt: string;
  finishedAt: string | null;
}
// GET /simulator-attempts (backend: SimulatorService.myAttempts)
export interface SimulatorAttemptHistoryItem {
  attemptId: string;
  simulatorName: string;
  score: number;
  rank: string | null;
  status: string;
  startedAt: string;
  finishedAt: string | null;
}

// ─────────────── Admin content-CRUD DTO'lari (mavjud backend endpoint'lari) ───────────────
// Bu tiplar api/src/admin/*.service.ts + materials/live-admin.service.ts DTO'lari bilan mos.
interface AdminTranslationTitle {
  lang: string;
  title: string;
  description?: string;
}
interface AdminTranslationName {
  lang: string;
  name: string;
  description?: string;
}
export interface AdminCreateTestDto {
  moduleId?: string | null;
  timeLimit?: number;
  tier?: string;
  isDemo?: boolean;
  kind?: string;
  passScore?: number;
  translations: AdminTranslationTitle[];
  questions: {
    type?: string;
    points?: number;
    order?: number;
    topicId?: string | null;
    translations: { lang: string; content: string; explanation?: string | null }[];
    options: {
      order?: number;
      isCorrect: boolean;
      translations: { lang: string; text: string }[];
    }[];
  }[];
}
export interface AdminCreateSimulatorDto {
  moduleId?: string;
  order?: number;
  tier?: string;
  isDemo?: boolean;
  passPercent?: number;
  translations: AdminTranslationName[];
  situations: unknown[];
}
export interface AdminUpdateSimulatorDto {
  tier?: string;
  isDemo?: boolean;
  isActive?: boolean;
  passPercent?: number;
}
export interface AdminCreateCourseDto {
  moduleId?: string;
  category: string;
  order?: number;
  tier?: string;
  isPremium?: boolean;
  isDemo?: boolean;
  translations: AdminTranslationTitle[];
  lessons: unknown[];
}
export interface AdminUpdateCourseDto {
  category?: string;
  tier?: string;
  isPremium?: boolean;
  isDemo?: boolean;
  isActive?: boolean;
}
export interface AdminCreateModuleDto {
  category: string;
  order?: number;
  tier?: string;
  isPremium?: boolean;
  isDemo?: boolean;
  translations: AdminTranslationName[];
  topics?: unknown[];
}
export interface AdminUpdateModuleDto {
  category?: string;
  tier?: string;
  isPremium?: boolean;
  isDemo?: boolean;
  isActive?: boolean;
  translations?: AdminTranslationName[]; // [B8/O2] ko'p tilli nom/tavsif tahriri
}
export interface AdminCreateLiveTestDto {
  scheduledTime?: string;
  questionIds?: string[];
  timeLimitMinutes?: number;
  perQuestionSeconds?: number;
  basePoints?: number;
  tier?: string;
  isPremium?: boolean;
  translations: AdminTranslationName[];
}
export interface AdminUpdateLiveTestDto {
  scheduledTime?: string | null;
  questionIds?: string[];
  timeLimitMinutes?: number;
  perQuestionSeconds?: number | null;
  basePoints?: number;
  tier?: string;
  isPremium?: boolean;
  isActive?: boolean;
}
export interface AdminMutationResult {
  id: string;
  [k: string]: unknown;
}

export interface AdminUpdateTestDto {
  moduleId?: string | null;
  timeLimit?: number;
  tier?: string;
  isDemo?: boolean;
  kind?: string;
  passScore?: number;
  isActive?: boolean;
}
export interface AdminTestDetailOption {
  id: string;
  text: string;
  isCorrect: boolean;
  order: number;
}
export interface AdminTestDetailQuestion {
  id: string;
  content: string;
  /** [T10] javob izohi */
  explanation: string | null;
  /** [T17] mavzu */
  topicId: string | null;
  points: number;
  order: number;
  options: AdminTestDetailOption[];
}
/** Admin-only — options.isCorrect BILAN (tahrirlash uchun; talabaga hech qachon yuborilmaydi). */
export interface AdminTestDetail {
  id: string;
  title: string;
  timeLimit: number;
  tier: string;
  isDemo: boolean;
  kind: string;
  moduleId: string | null;
  passScore: number;
  isActive: boolean;
  questions: AdminTestDetailQuestion[];
}
export interface AdminAddQuestionDto {
  type?: string;
  points?: number;
  order?: number;
  topicId?: string | null;
  translations: { lang: string; content: string; explanation?: string | null }[];
  options: { order?: number; isCorrect: boolean; translations: { lang: string; text: string }[] }[];
}
export interface AdminUpdateQuestionDto {
  points?: number;
  order?: number;
  topicId?: string | null;
  translations?: { lang: string; content: string; explanation?: string | null }[];
}
export interface AdminAddOptionDto {
  order?: number;
  isCorrect: boolean;
  translations: { lang: string; text: string }[];
}
export interface AdminUpdateOptionDto {
  order?: number;
  isCorrect?: boolean;
  translations?: { lang: string; text: string }[];
}

// ─────────────── Foydalanuvchilar (admin) ───────────────
export interface AdminUserRow {
  id: string;
  telegramId: string;
  fullName: string;
  username: string | null;
  role: string;
  isPremium: boolean;
  isBlocked: boolean;
  createdAt: string;
}
export interface AdminUsersList {
  rows: AdminUserRow[];
  total: number;
  page: number;
  pageSize: number;
}
export interface AdminUpdateUserDto {
  role?: string;
  isPremium?: boolean;
  isBlocked?: boolean;
}

// ─────────────── Urinish per-savol ko'rib chiqish ───────────────
export interface AttemptReviewQuestion {
  questionId: string;
  content: string;
  /** [T10] javob izohi (bo'lsa) */
  explanation: string | null;
  /** [T17] mavzu */
  topicId: string | null;
  topicName: string | null;
  order: number;
  points: number;
  skipped: boolean;
  yourOptionId: string | null;
  yourText: string | null;
  isCorrect: boolean;
  correctOptionId: string | null;
  correctText: string | null;
}
export interface ReviewTopicAgg {
  topicId: string;
  name: string;
  total: number;
  correct: number;
  accuracy: number;
}
export interface AttemptReviewResult {
  attemptId: string;
  kind: string;
  /** [T17] mavzu kesimida natija (faqat real topic biriktirilganlar) */
  byTopic: ReviewTopicAgg[];
  /** [T29] review'dan qayta urinish uchun */
  testId: string | null;
  testTitle: string;
  /** [T16] server-hisoblangan xulosa — TestResult bilan bir manba/semantika */
  summary: {
    score: number;
    total: number;
    percentage: number;
    skipped: number;
    passed: boolean;
    passThreshold: number;
  };
  questions: AttemptReviewQuestion[];
}

// [PAST] Xatolar banki ro'yxati — GET /practice/mistakes
export interface MistakesBank {
  total: number;
  shown: number;
  premiumLimited: boolean;
  items: { questionId: string; content: string; topicName: string | null }[];
}

// [TF-4] Mashq markazi — GET /practice/summary
export interface PracticeSummary {
  mistakes: number;
  due: number;
  leeches: number;
  /** [PAST] keyingi takrorlash muddati (due=0 bo'lganda ko'rsatiladi) */
  nextDueAt: string | null;
}

// [№21] E'lonlar
export interface AnnouncementItem {
  id: string;
  title: string;
  body: string | null;
}
export interface AdminAnnouncementRow {
  id: string;
  isActive: boolean;
  order: number;
  startsAt: string | null;
  endsAt: string | null;
  title: string;
  body: string | null;
}

// [№15/20/23] Questlar, freeze, kalendar
export interface QuestItem {
  key: string;
  target: number;
  progress: number;
  done: boolean;
}
export interface QuestsState {
  quests: QuestItem[];
  allDone: boolean;
  claimed: boolean;
  claimable: boolean;
  streak: number;
  rewardIn: number;
  rewardDays: number;
}
export interface FreezeStatus {
  weeklyLeft: number;
  bonus: number;
}
export interface CalendarDay {
  day: string;
  count: number;
  frozen: boolean;
}
export interface ActivityCalendar {
  days: CalendarDay[];
  activeDays: number;
}

// [№17] Tayyorgarlik yo'li
export interface PathNode {
  kind: "material" | "lesson" | "test" | "simulator";
  id: string;
  title: string;
  state: "done" | "active" | "locked" | "premium";
  meta?: string;
}
export interface PathData {
  module: { id: string; name: string } | null;
  nodes: PathNode[];
  progress: number;
}

// [№22/25] Jamoa va liga
export interface GroupMemberRow {
  userId: string;
  fullName: string;
  score: number;
  rank: number;
}
export interface MyGroup {
  group: {
    id: string;
    name: string;
    code: string | null;
    isOwner: boolean;
    memberCount: number;
    totalScore: number;
    division: string | null;
    nextDivisionAt: number | null;
  } | null;
  members?: GroupMemberRow[];
}
export interface GroupLeaderboardRow {
  id: string;
  name: string;
  memberCount: number;
  totalScore: number;
  rank: number;
}

// [T17/T30] Admin: modullar va mavzular
export interface AdminModuleRow {
  id: string;
  name: string;
  category: string;
  isActive: boolean;
  topicCount: number;
  testCount: number;
}
export interface AdminTopicRow {
  id: string;
  moduleId: string;
  name: string;
  questionCount: number;
}
