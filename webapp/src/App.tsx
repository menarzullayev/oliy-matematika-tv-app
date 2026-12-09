import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import type { UserDto } from "@malakapro/shared";
import {
  getTelegram,
  supportsFullscreen,
  isFullscreenNow,
  setFullscreen as tgSetFullscreen,
  shareMessage,
  getSettingsButton,
  setHapticsEnabled,
} from "./telegram";
import { kv } from "./appStorage";
import { loadPrefs, savePrefs } from "./storage";
import { Settings } from "./screens/Settings";
import {
  finishAttempt,
  getCourse,
  getCourses,
  getLesson,
  getLiveTest,
  getLiveTests,
  joinLiveTest,
  getMaterials,
  getMaterialModule,
  getMaterialTopic,
  getProfile,
  getSimulators,
  getTests,
  login,
  startAttempt,
  getActiveAttempt,
  startMistakesPractice,
  startReviewSession,
  claimReferral,
  shareAttemptResult,
  startSimulator,
  submitAnswer,
} from "./api";
import type {
  AttemptStart,
  CourseDetail,
  CourseListItem,
  DuelResult,
  DuelStart,
  FinishResult,
  Leaderboard,
  LessonDetail,
  LiveAnswerResult,
  LiveJoinResult,
  LiveTestDetail,
  LiveTestListItem,
  MaterialFileRef,
  MaterialModuleDetail,
  MaterialModuleListItem,
  MaterialTopicDetail,
  SimulatorFinishResult,
  SimulatorListItem,
  SimulatorStart,
  PsychoFinishResult,
  TestListItem,
  CertificateItem,
} from "./types";
import { t, normLang, LANGS, LANG_LABEL, type Lang } from "./i18n";
import {
  colors,
  primary,
  iconBtn,
  btn,
  navCard,
  iconBadge,
  pill,
  sectionTitle,
  radius,
} from "./theme";
import { ProgressRing, Badge, HeroHeader } from "./ui";
import { Shell, Header, BottomNav } from "./shell/Chrome";
import type { TabId } from "./shell/Chrome";
import { Home } from "./screens/Home";
import Onboarding from "./screens/Onboarding";
import { Tests } from "./screens/Tests";
import { TestCollectionDetail } from "./screens/TestCollectionDetail";
import { TestRun } from "./screens/TestRun";
import { TestResult } from "./screens/TestResult";
import { AttemptReview } from "./screens/AttemptReview";
import { MistakesList } from "./screens/MistakesList";
import { SimList } from "./screens/SimList";
import { SimIntro } from "./screens/SimIntro";
import { SimRun } from "./screens/SimRun";
import { SimResult } from "./screens/SimResult";
import { PsychoIntro } from "./screens/PsychoIntro";
import { PsychoRun } from "./screens/PsychoRun";
import { PsychoResult } from "./screens/PsychoResult";
import { CourseList } from "./screens/CourseList";
import { CourseDetail as CourseDetailScreen } from "./screens/CourseDetail";
import { Lesson } from "./screens/Lesson";
import { Materials } from "./screens/Materials";
import { MaterialTopic } from "./screens/MaterialTopic";
import { FileViewer } from "./screens/FileViewer";
import { LiveList } from "./screens/LiveList";
import { LiveDetail } from "./screens/LiveDetail";
import { LivePlay } from "./screens/LivePlay";
import { Interaktiv } from "./screens/Interaktiv";
import { Tools as ToolsScreen } from "./screens/Tools";
import { normStyle, type StyleId } from "./StylePicker";
import { AdminTools } from "./screens/AdminTools";
import { DuelIntro } from "./screens/DuelIntro";
import { DuelSearch } from "./screens/DuelSearch";
import { DuelPlay } from "./screens/DuelPlay";
import { DuelResult as DuelResultScreen } from "./screens/DuelResult";
import { Premium } from "./screens/Premium";
import { Payment } from "./screens/Payment";
import { Certificates } from "./screens/Certificates";
import { CertificateView } from "./screens/CertificateView";
import { Verify } from "./screens/Verify";
import { Natijalar } from "./screens/Natijalar";
import { Reyting } from "./screens/Reyting";
import { PrizeBoard } from "./screens/PrizeBoard";
import { Profile } from "./screens/Profile";
import { Admin, type AdminEntity } from "./screens/Admin";
import { AdminList } from "./screens/AdminList";
import { AdminForm } from "./screens/AdminForm";
import { AdminQuestions } from "./screens/AdminQuestions";
import { resetDraftQuestions } from "./screens/adminDraft";
import { AdminPayments } from "./screens/AdminPayments";
import { AdminPrize } from "./screens/AdminPrize";

const LANG_KEY = "malakapro_lang";

type Phase = "loading" | "no-tg" | "error" | "ready";
type Screen =
  | { name: "list" }
  | { name: "tests"; module?: { id: string; name: string } | null }
  | { name: "collection-detail"; collectionId: string }
  | { name: "test"; attempt: AttemptStart }
  | { name: "result"; result: FinishResult }
  | { name: "attempt"; attemptId: string; result?: FinishResult; from?: "home" | "natijalar" }
  | { name: "mistakes-list" }
  | { name: "interaktiv" }
  | { name: "tools" }
  | { name: "sim-list" }
  | { name: "sim-intro"; sim: SimulatorListItem }
  | { name: "sim-run"; start: SimulatorStart; simLang: string }
  | { name: "sim-result"; result: SimulatorFinishResult }
  | { name: "psycho-intro" }
  | { name: "psycho-run"; start: SimulatorStart }
  | { name: "psycho-result"; result: PsychoFinishResult }
  | { name: "course-list" }
  | { name: "course-detail"; course: CourseDetail }
  | { name: "lesson"; lesson: LessonDetail }
  | { name: "material-list" }
  | { name: "material-detail"; module: MaterialModuleDetail }
  | { name: "material-topic"; topic: MaterialTopicDetail }
  | { name: "file-viewer"; file: MaterialFileRef; topic: MaterialTopicDetail }
  | { name: "live-list" }
  | { name: "live-detail"; test: LiveTestDetail }
  | { name: "live-play"; test: LiveTestDetail; join: LiveJoinResult }
  | { name: "duel-intro" }
  | { name: "duel-search" }
  | { name: "duel-play"; start: DuelStart }
  | { name: "duel-result"; result: DuelResult }
  | { name: "premium" }
  | { name: "payment"; tier: string; planCode?: string }
  | { name: "natijalar" }
  | { name: "reyting" }
  | { name: "prize-board" }
  | { name: "certificates" }
  | { name: "certificate-view"; cert: CertificateItem }
  | { name: "verify"; code?: string }
  | { name: "profile" }
  | { name: "settings" }
  | { name: "admin" }
  | { name: "admin-list"; entity: AdminEntity }
  | { name: "admin-form"; entity: AdminEntity; id?: string }
  | { name: "admin-questions"; entity: AdminEntity; id?: string }
  | { name: "admin-payments" }
  | { name: "admin-tools" }
  | { name: "admin-prize" };

/** Foydalanuvchi admin/superadmin ekanini tekshiradi (role-gate). */
function isAdmin(user: UserDto | null): boolean {
  return user?.role === "admin" || user?.role === "superadmin";
}

/** [FIX-3] Global xato toast + sessiya tugaganda qayta-login (api.ts eventlarini tinglaydi). */
function GlobalErrorToast() {
  const [toast, setToast] = useState("");
  useEffect(() => {
    const onErr = (e: Event) => setToast((e as CustomEvent<string>).detail || "Xato");
    const onReauth = () => window.location.reload();
    window.addEventListener("mp:api-error", onErr);
    window.addEventListener("mp:reauth", onReauth);
    return () => {
      window.removeEventListener("mp:api-error", onErr);
      window.removeEventListener("mp:reauth", onReauth);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(id);
  }, [toast]);
  if (!toast) return null;
  return (
    <div
      onClick={() => setToast("")}
      style={{
        position: "fixed",
        left: 16,
        right: 16,
        bottom: 20,
        zIndex: 9999,
        background: colors.text,
        color: colors.surface,
        padding: "12px 16px",
        borderRadius: 12,
        fontSize: 14,
        textAlign: "center",
        cursor: "pointer",
        boxShadow: "0 4px 20px rgba(0,0,0,0.25)",
      }}
    >
      {toast}
    </div>
  );
}

/** [FIX-4] Global ErrorBoundary — oq-ekran o'rniga tiklanadigan xato UI. */
class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            minHeight: "100vh",
            gap: 12,
            padding: 24,
            textAlign: "center",
            fontFamily: "system-ui, sans-serif",
            color: colors.text,
          }}
        >
          <p style={{ fontSize: 15, margin: 0 }}>⚠️ Xatolik yuz berdi</p>
          <button style={primary} onClick={() => location.reload()}>
            Qayta yuklash
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <GlobalErrorToast />
      <AppInner />
    </ErrorBoundary>
  );
}

function AppInner() {
  const [lang, setLangState] = useState<Lang>("uz");
  const [user, setUser] = useState<UserDto | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  // [Spec] Onboarding faqat birinchi ochilishда (mp_onboarded bayrog'i).
  const [onboarded, setOnboarded] = useState<boolean>(() => {
    try {
      return localStorage.getItem("mp_onboarded") === "1";
    } catch {
      return true;
    }
  });
  const [err, setErr] = useState("");
  const [tests, setTests] = useState<TestListItem[]>([]);
  const [simulators, setSimulators] = useState<SimulatorListItem[]>([]);
  const [courses, setCourses] = useState<CourseListItem[]>([]);
  const [materials, setMaterials] = useState<MaterialModuleListItem[]>([]);
  const [liveTests, setLiveTests] = useState<LiveTestListItem[]>([]);
  const [screen, setScreen] = useState<Screen>({ name: "list" });
  // [T2] Yakunlanmagan urinish — kirishda serverdan tekshiriladi, taklif modali
  const [resume, setResume] = useState<AttemptStart | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [fullscreen, setFullscreen] = useState(false);
  const [visualStyle, setVisualStyle] = useState<StyleId>("dashboard");

  // [Spec] Tema/zichlikni root data-atributiga o'rnatamiz (styles.css CSS var'lari shu orqali).
  useEffect(() => {
    const root = document.documentElement;
    let initTheme: "light" | "dark" = "light";
    let initDensity: "comfortable" | "compact" = "comfortable";
    try {
      const savedT = localStorage.getItem("mp_theme");
      if (savedT === "dark" || savedT === "light") initTheme = savedT;
      else if (root.dataset.theme === "dark") initTheme = "dark";
      const savedD = localStorage.getItem("mp_density");
      if (savedD === "compact" || savedD === "comfortable") initDensity = savedD;
    } catch {
      /* localStorage yo'q */
    }
    setTheme(initTheme);
    setDensity(initDensity);
    root.dataset.theme = initTheme;
    root.dataset.density = initDensity;
    let initStyle: StyleId = "dashboard";
    try {
      initStyle = normStyle(localStorage.getItem("mp_style"));
    } catch {
      /* localStorage yo'q */
    }
    setVisualStyle(initStyle);
    root.dataset.style = initStyle;
  }, []);

  function applyTheme(nextTheme: "light" | "dark", persist = true) {
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    try {
      localStorage.setItem("mp_theme", nextTheme);
    } catch {
      /* localStorage yo'q */
    }
    if (persist) void savePrefs(kv, { theme: nextTheme });
  }

  function toggleTheme() {
    applyTheme(theme === "dark" ? "light" : "dark");
  }

  // [Settings] haptik sozlamasi (CloudStorage/localStorage'ga yoziladi)
  const [haptics, setHaptics] = useState(true);
  function changeHaptics(on: boolean) {
    setHaptics(on);
    setHapticsEnabled(on);
    void savePrefs(kv, { haptics: on });
  }

  // [Settings] Saqlangan sozlamalar (CloudStorage — boshqa qurilmadan ham) ilova tayyor bo'lgach bir marta qo'llanadi.
  const prefsAppliedRef = useRef(false);
  useEffect(() => {
    if (phase !== "ready" || prefsAppliedRef.current) return;
    prefsAppliedRef.current = true;
    void loadPrefs(kv).then((p) => {
      if (!p) return;
      if (typeof p.haptics === "boolean") {
        setHaptics(p.haptics);
        setHapticsEnabled(p.haptics);
      }
      if (p.theme && p.theme !== theme) applyTheme(p.theme, false);
      if (p.lang && normLang(p.lang) !== lang) void changeLang(normLang(p.lang));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [phase]);

  // [Settings] Telegram kontekst-menyusidagi "Sozlamalar" — faqat oddiy ekranlarda (faol
  // test/duel/live paytida va sozlamalar ekranining o'zida yashirin).
  const settingsReturnRef = useRef<Screen>({ name: "list" });
  useEffect(() => {
    const sb = getSettingsButton();
    if (!sb) return;
    const hiddenOn: Screen["name"][] = [
      "settings",
      "test",
      "sim-run",
      "psycho-run",
      "live-play",
      "duel-search",
      "duel-play",
    ];
    if (phase !== "ready" || !onboarded || hiddenOn.includes(screen.name)) {
      sb.hide();
      return;
    }
    const handler = () => {
      settingsReturnRef.current = screen;
      setScreen({ name: "settings" });
    };
    sb.onClick(handler);
    sb.show();
    return () => {
      sb.offClick(handler);
      sb.hide();
    };
  }, [screen, phase, onboarded]);

  function changeStyle(s: StyleId) {
    setVisualStyle(s);
    document.documentElement.dataset.style = s;
    try {
      localStorage.setItem("mp_style", s);
    } catch {
      /* localStorage yo'q */
    }
  }

  function toggleDensity() {
    setDensity((prev) => {
      const next = prev === "compact" ? "comfortable" : "compact";
      document.documentElement.dataset.density = next;
      try {
        localStorage.setItem("mp_density", next);
      } catch {
        /* localStorage yo'q */
      }
      return next;
    });
  }

  // [Bot API 8.0] Haqiqiy Telegram fullscreen — holat `fullscreenChanged` orqali sinxron.
  function toggleFull() {
    tgSetFullscreen(!isFullscreenNow());
  }

  function setLang(l: Lang) {
    setLangState(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* localStorage yo'q — e'tibor bermaymiz */
    }
    void savePrefs(kv, { lang: l });
  }

  // Til almashganda joriy tilга mos kontentni qayta yuklaymiz.
  async function changeLang(l: Lang) {
    if (l === lang) return;
    setLang(l);
    try {
      const [ts, sims, crs, mats, lts] = await Promise.all([
        getTests(l),
        getSimulators(l),
        getCourses(l),
        getMaterials(l),
        getLiveTests(l),
      ]);
      setTests(ts);
      setSimulators(sims);
      setCourses(crs);
      setMaterials(mats);
      setLiveTests(lts);
    } catch {
      /* qayta yuklash muvaffaqiyatsiz — joriy ro'yxat qoladi */
    }
  }

  useEffect(() => {
    const tg = getTelegram();
    tg?.ready();
    tg?.expand();
    // Sessiya hisoblagichi — addToHomeScreen taklifi 3-sessiyadan boshlab ko'rsatiladi.
    try {
      localStorage.setItem(
        "mp_sessions",
        String(Number(localStorage.getItem("mp_sessions") ?? "0") + 1),
      );
    } catch {
      /* localStorage yo'q */
    }
    const stored = (() => {
      try {
        return localStorage.getItem(LANG_KEY);
      } catch {
        return null;
      }
    })();
    const initial = normLang(stored ?? tg?.initDataUnsafe?.user?.language_code);
    setLangState(initial);
    // [Bot API 8.0] Fullscreen holatini Telegram eventidan sinxronlaymiz + swipe'ni o'chiramiz.
    const onFsChange = () => setFullscreen(isFullscreenNow());
    const onFsFailed = (payload?: unknown) => {
      setFullscreen(false);
      const err =
        payload && typeof payload === "object" && "error" in payload
          ? String((payload as { error?: unknown }).error)
          : "";
      const msg = err === "UNSUPPORTED" ? t(initial, "fs_unsupported") : t(initial, "fs_failed");
      if (typeof window !== "undefined")
        window.dispatchEvent(new CustomEvent("mp:api-error", { detail: msg }));
    };
    tg?.onEvent?.("fullscreenChanged", onFsChange);
    tg?.onEvent?.("fullscreenFailed", onFsFailed);
    tg?.disableVerticalSwipes?.();
    setFullscreen(isFullscreenNow());
    const cleanupFs = () => {
      tg?.offEvent?.("fullscreenChanged", onFsChange);
      tg?.offEvent?.("fullscreenFailed", onFsFailed);
    };
    if (!tg || !tg.initData) {
      setPhase("no-tg");
      return cleanupFs;
    }
    void (async () => {
      try {
        const auth = await login(tg.initData);
        localStorage.setItem("access_token", auth.accessToken);
        localStorage.setItem("refresh_token", auth.refreshToken);
        const u = await getProfile(auth.accessToken);
        setUser(u);
        // Foydalanuvchi ilgari til tanlagan bo'lsa — o'shani, aks holda profil tilini.
        const effective = normLang(stored ?? u.language);
        setLangState(effective);
        const [ts, sims, crs, mats, lts] = await Promise.all([
          getTests(effective),
          getSimulators(effective),
          getCourses(effective),
          getMaterials(effective),
          getLiveTests(effective),
        ]);
        setTests(ts);
        setSimulators(sims);
        setCourses(crs);
        setMaterials(mats);
        setLiveTests(lts);
        setPhase("ready");
        // [referral] Do'st taklif havolasi: `?ref=ref_<id>` (bot) yoki start_param.
        // Login'dan keyin AVTO-claim (best-effort, idempotent — server o'zi/allaqachon/yangi-emas gate qiladi).
        const refParam =
          (tg?.initDataUnsafe?.start_param?.startsWith("ref_")
            ? tg.initDataUnsafe.start_param
            : "") ||
          new URLSearchParams(window.location.search).get("ref") ||
          "";
        if (refParam.startsWith("ref_")) {
          void claimReferral(refParam).catch(() => undefined);
        }
        // [№14] Deep-link: `?p=<target>` (bot tugmasidan — har doim ishlaydi) yoki
        // `startapp=<target>` (faqat Main Mini App yoqilganda) → kerakli ekran.
        const sp =
          tg?.initDataUnsafe?.start_param ||
          new URLSearchParams(window.location.search).get("p") ||
          "";
        if (sp === "live") setScreen({ name: "live-list" });
        else if (sp === "psycho") setScreen({ name: "psycho-intro" });
        else if (sp === "tests") setScreen({ name: "tests" });
        else if (sp === "review") {
          try {
            // [O2] `lang` — eskirgan closure qiymati; `effective` real tanlangan til
            const a = await startReviewSession(effective);
            a.title = t(effective, "rev_run_title");
            setScreen({ name: "test", attempt: a });
          } catch {
            setScreen({ name: "tests" }); // navbat bo'sh — halol fallback
          }
        }
      } catch (e) {
        setErr((e as Error).message);
        setPhase("error");
      }
    })();
    return cleanupFs;
  }, []);

  // [FIX-5] Joriy ekranning "ortga" nishoni — inline onBack'lar bilan bir xil.
  async function goBack() {
    switch (screen.name) {
      case "sim-intro":
      case "sim-run":
      case "sim-result":
        setScreen({ name: "sim-list" });
        break;
      case "course-detail":
        setCourses(await getCourses(lang));
        setScreen({ name: "course-list" });
        break;
      case "lesson": {
        const c = await getCourse(screen.lesson.courseId, lang);
        setScreen({ name: "course-detail", course: c });
        break;
      }
      case "material-detail":
        setScreen({ name: "material-list" });
        break;
      case "material-topic": {
        const m = await getMaterialModule(screen.topic.moduleId, lang);
        setScreen({ name: "material-detail", module: m });
        break;
      }
      case "file-viewer":
        setScreen({ name: "material-topic", topic: screen.topic });
        break;
      case "live-detail":
      case "live-play":
        setScreen({ name: "live-list" });
        break;
      case "duel-intro":
      case "duel-search":
      case "duel-play":
      case "duel-result":
        setScreen({ name: "interaktiv" });
        break;
      case "psycho-run":
      case "psycho-result":
        setScreen({ name: "psycho-intro" });
        break;
      case "psycho-intro":
      case "tools":
        setScreen({ name: "interaktiv" });
        break;
      case "attempt":
        if (screen.result) setScreen({ name: "result", result: screen.result });
        else if (screen.from === "natijalar") setScreen({ name: "natijalar" });
        else setScreen({ name: "list" });
        break;
      case "test":
        // [T4] Aktiv test paytida Back = tark etish EMAS — runner'dagi yakunlash
        // modalini ochamiz (urinish serverda osilib qolmasin)
        window.dispatchEvent(new CustomEvent("mp:test-back"));
        break;
      case "mistakes-list":
        setScreen({ name: "list" });
        break;
      case "settings":
        setScreen(
          settingsReturnRef.current.name === "settings"
            ? { name: "list" }
            : settingsReturnRef.current,
        );
        break;
      case "result":
      case "collection-detail":
        setScreen({ name: "tests" });
        break;
      case "payment":
        setScreen({ name: "premium" });
        break;
      case "certificate-view":
      case "verify":
        setScreen({ name: "certificates" });
        break;
      case "reyting":
        setScreen({ name: "natijalar" });
        break;
      case "admin":
        setScreen({ name: "profile" });
        break;
      case "admin-list":
      case "admin-payments":
      case "admin-tools":
      case "admin-prize":
        setScreen({ name: "admin" });
        break;
      case "admin-form":
        setScreen({ name: "admin-list", entity: screen.entity });
        break;
      case "admin-questions":
        setScreen({ name: "admin-form", entity: screen.entity, id: screen.id });
        break;
      default:
        setScreen({ name: "list" });
    }
  }

  // [T2] Kirishda aktiv (yakunlanmagan) urinish bormi — resume taklifi.
  useEffect(() => {
    if (phase !== "ready" || !onboarded) return;
    let alive = true;
    void getActiveAttempt(lang)
      .then((a) => {
        if (alive && a) setResume(a);
      })
      .catch(() => {
        /* resume taklifi ixtiyoriy — xatoda jim */
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [phase, onboarded]);

  // [FIX-5] Telegram native BackButton — "list"dan tashqari barcha ekranlarda.
  // Onboarding hali tugamagan bo'lsa — BackButton'ni butunlay Onboarding o'zi
  // boshqaradi (o'zining ichki step/slide holatiga qarab), bu yerda tegilmaydi.
  useEffect(() => {
    if (!onboarded) return;
    const bb = getTelegram()?.BackButton;
    if (!bb) return;
    if (screen.name === "list" || screen.name === "interaktiv") {
      bb.hide();
      return;
    }
    const handler = () => void goBack();
    bb.onClick(handler);
    bb.show();
    return () => {
      bb.offClick(handler);
      bb.hide();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [screen, lang, onboarded]);

  if (phase === "loading") return <Center>{t(lang, "loading")}</Center>;
  if (phase === "no-tg") return <Center>📱 {t(lang, "open_in_tg")}</Center>;
  if (phase === "error")
    return (
      <Center>
        <div style={{ fontSize: 40 }}>⚠️</div>
        <b>{t(lang, "error")}</b>
        <p style={{ opacity: 0.6, fontSize: 13 }}>{err}</p>
      </Center>
    );

  // [Spec] Birinchi ochilishда onboarding (auth→til→welcome). Qaytgan foydalanuvchi
  // to'g'ridan-to'g'ri home'ga o'tadi (mp_onboarded). Auth avtomat (Telegram) — bloklamaydi.
  if (!onboarded)
    return (
      <Onboarding
        lang={lang}
        user={user}
        tests={tests}
        onChangeLang={changeLang}
        onDone={() => {
          try {
            localStorage.setItem("mp_onboarded", "1");
          } catch {
            /* localStorage yo'q — e'tibor bermaymiz */
          }
          setOnboarded(true);
        }}
      />
    );

  // [Spec] Har ekran uchun chrome meta: immersive (header/nav yashirin), brand/back, tab, sarlavha.
  function chromeMeta(name: Screen["name"]): {
    immersive: boolean;
    brand: boolean;
    back: boolean;
    tab: TabId;
    title: string;
    sub?: string;
  } {
    switch (name) {
      case "list":
        return {
          immersive: false,
          brand: true,
          back: false,
          tab: "home",
          title: "Oliy Matematika TV",
          sub: t(lang, "h_home_sub"),
        };
      case "tests":
        return {
          immersive: false,
          brand: true,
          back: false,
          tab: "tests",
          title: t(lang, "tab_tests"),
          sub: t(lang, "h_home_sub"),
        };
      case "interaktiv":
        return {
          immersive: false,
          brand: true,
          back: false,
          tab: "interaktiv",
          title: t(lang, "navb_interaktiv"),
          sub: t(lang, "ia_hub_sub"),
        };
      case "tools":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "interaktiv",
          title: t(lang, "tl_title"),
        };
      case "sim-list":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "interaktiv",
          title: t(lang, "simulators_title"),
        };
      case "course-list":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "interaktiv",
          title: t(lang, "courses_title"),
        };
      case "material-list":
        return {
          immersive: false,
          brand: true,
          back: false,
          tab: "materials",
          title: t(lang, "materials_title"),
        };
      case "live-list":
        return {
          immersive: false,
          brand: true,
          back: false,
          tab: "live",
          title: t(lang, "live_title"),
        };
      case "mistakes-list":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "home",
          title: t(lang, "mist_page_title"),
        };
      case "natijalar":
        return {
          immersive: false,
          brand: true,
          back: false,
          tab: "natijalar",
          title: t(lang, "results_title"),
        };
      case "reyting":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "natijalar",
          title: t(lang, "nav_leaderboard"),
        };
      case "certificates":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "certificates_title"),
        };
      case "certificate-view":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "certificates_title"),
        };
      case "verify":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "verify_title"),
        };
      case "profile":
        return {
          immersive: false,
          brand: true,
          back: false,
          tab: "profile",
          title: t(lang, "profile_title"),
        };
      case "settings":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "settings_title"),
        };
      case "premium":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "home",
          title: t(lang, "premium_title"),
        };
      case "payment":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "home",
          title: t(lang, "pay_title"),
        };
      case "admin":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "admin_title"),
        };
      case "admin-list":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "admin_list_title"),
        };
      case "admin-form":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "admin_form_title"),
        };
      case "admin-questions":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "admin_q_title"),
        };
      case "admin-payments":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "admin_payments"),
        };
      case "admin-tools":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "at_title"),
        };
      case "admin-prize":
        return {
          immersive: false,
          brand: false,
          back: true,
          tab: "profile",
          title: t(lang, "admin_prize_title"),
        };
      default:
        return { immersive: true, brand: false, back: true, tab: "home", title: "" };
    }
  }

  // Pastki nav tab bosilganda mavjud setScreen o'tishlariga bog'laymiz.
  function onTab(id: TabId) {
    switch (id) {
      case "home":
        setScreen({ name: "list" });
        break;
      case "tests":
        setScreen({ name: "tests" });
        break;
      case "materials":
        setScreen({ name: "material-list" });
        break;
      case "interaktiv":
        setScreen({ name: "interaktiv" });
        break;
      case "live":
        setScreen({ name: "live-list" });
        break;
      case "natijalar":
        setScreen({ name: "natijalar" });
        break;
      case "profile":
        setScreen({ name: "profile" });
        break;
    }
  }

  const meta = chromeMeta(screen.name);
  const body: ReactNode = ((): ReactNode => {
    if (screen.name === "tests") {
      return (
        <Tests
          lang={lang}
          user={user}
          tests={tests}
          onStart={async (id) => {
            const a = await startAttempt(id, lang);
            setScreen({ name: "test", attempt: a });
          }}
          onPractice={async (id) => {
            // [T10] mashq rejimi — izohlar bilan, statistikasiz
            const a = await startAttempt(id, lang, "practice");
            setScreen({ name: "test", attempt: a });
          }}
          moduleFilter={screen.module ?? null}
          onClearFilter={() => setScreen({ name: "tests" })}
          onOpenCollection={(collectionId) =>
            setScreen({ name: "collection-detail", collectionId })
          }
          onGoPremium={() => setScreen({ name: "premium" })}
        />
      );
    }
    if (screen.name === "collection-detail") {
      return (
        <TestCollectionDetail
          lang={lang}
          user={user}
          collectionId={screen.collectionId}
          onBack={() => setScreen({ name: "tests" })}
          onStart={async (id) => {
            const a = await startAttempt(id, lang);
            setScreen({ name: "test", attempt: a });
          }}
          onGoPremium={() => setScreen({ name: "premium" })}
        />
      );
    }
    if (screen.name === "test") {
      return (
        <TestRun
          lang={lang}
          attempt={screen.attempt}
          onDone={(r) => setScreen({ name: "result", result: r })}
        />
      );
    }
    if (screen.name === "result") {
      // [T29] Keyingi mavjud (kirish huquqi bor) test — davomlovchi CTA uchun
      const hasPrem =
        user?.role === "admin" || user?.role === "superadmin" || user?.isPremium === true;
      const curIdx = tests.findIndex((t2) => t2.id === screen.result.testId);
      const nextTest = tests
        .slice(curIdx >= 0 ? curIdx + 1 : 0)
        .find((t2) => t2.tier === "free" || t2.isDemo || hasPrem);
      return (
        <TestResult
          lang={lang}
          result={screen.result}
          onBack={() => setScreen({ name: "tests" })}
          onReview={() =>
            setScreen({
              name: "attempt",
              attemptId: screen.result.attemptId,
              result: screen.result,
            })
          }
          onCert={() => setScreen({ name: "certificates" })}
          onRetry={
            screen.result.testId
              ? async () => {
                  const a = await startAttempt(screen.result.testId!, lang);
                  setScreen({ name: "test", attempt: a });
                }
              : undefined
          }
          onNext={
            nextTest
              ? async () => {
                  const a = await startAttempt(nextTest.id, lang);
                  setScreen({ name: "test", attempt: a });
                }
              : undefined
          }
          onShare={async () => {
            // [T33] server kartani tayyorlaydi → native share dialogi
            const r = await shareAttemptResult(screen.result.attemptId, lang);
            shareMessage(r.preparedMessageId);
          }}
          onPractice={async () => {
            // [PAST] Yiqilgach xatolar ustida ishlash
            try {
              const a = await startMistakesPractice(lang);
              a.title = t(lang, "mist_run_title");
              setScreen({ name: "test", attempt: a });
            } catch {
              setScreen({ name: "tests" }); // bank bo'sh — halol fallback
            }
          }}
        />
      );
    }
    if (screen.name === "mistakes-list") {
      return (
        <MistakesList
          lang={lang}
          onBack={() => setScreen({ name: "list" })}
          onStart={async () => {
            const a = await startMistakesPractice(lang);
            a.title = t(lang, "mist_run_title");
            setScreen({ name: "test", attempt: a });
          }}
        />
      );
    }
    if (screen.name === "attempt") {
      return (
        <AttemptReview
          lang={lang}
          attemptId={screen.attemptId}
          onBack={() => {
            if (screen.result) setScreen({ name: "result", result: screen.result });
            else if (screen.from === "natijalar") setScreen({ name: "natijalar" });
            else setScreen({ name: "list" });
          }}
          onRetry={async (testId) => {
            const a = await startAttempt(testId, lang);
            setScreen({ name: "test", attempt: a });
          }}
        />
      );
    }
    if (screen.name === "sim-run") {
      return (
        <SimRun
          start={screen.start}
          lang={screen.simLang}
          onDone={(r) => setScreen({ name: "sim-result", result: r })}
        />
      );
    }
    if (screen.name === "sim-result") {
      return (
        <SimResult
          lang={lang}
          result={screen.result}
          onBack={() => setScreen({ name: "sim-list" })}
        />
      );
    }
    if (screen.name === "psycho-intro") {
      return (
        <PsychoIntro
          lang={lang}
          onBack={() => setScreen({ name: "interaktiv" })}
          onStart={async (simId) => {
            const s = await startSimulator(simId, lang);
            setScreen({ name: "psycho-run", start: s });
          }}
        />
      );
    }
    if (screen.name === "psycho-run") {
      return (
        <PsychoRun
          start={screen.start}
          lang={lang}
          onDone={(r: PsychoFinishResult) => setScreen({ name: "psycho-result", result: r })}
        />
      );
    }
    if (screen.name === "psycho-result") {
      return (
        <PsychoResult
          lang={lang}
          result={screen.result}
          onReplay={() => setScreen({ name: "psycho-intro" })}
          onBack={() => setScreen({ name: "interaktiv" })}
        />
      );
    }
    if (screen.name === "sim-intro") {
      return (
        <SimIntro
          lang={lang}
          sim={screen.sim}
          onBack={() => setScreen({ name: "sim-list" })}
          onStart={async () => {
            const s = await startSimulator(screen.sim.id, lang);
            setScreen({ name: "sim-run", start: s, simLang: lang });
          }}
        />
      );
    }
    if (screen.name === "sim-list") {
      return (
        <SimList
          lang={lang}
          user={user}
          simulators={simulators}
          onOpen={(sim) => setScreen({ name: "sim-intro", sim })}
        />
      );
    }
    if (screen.name === "course-list") {
      return (
        <CourseList
          lang={lang}
          user={user}
          courses={courses}
          onOpen={async (id) => {
            const c = await getCourse(id, lang);
            setScreen({ name: "course-detail", course: c });
          }}
        />
      );
    }
    if (screen.name === "course-detail") {
      return (
        <CourseDetailScreen
          lang={lang}
          course={screen.course}
          onBack={async () => {
            setCourses(await getCourses(lang));
            setScreen({ name: "course-list" });
          }}
          onOpenLesson={async (id) => {
            const l = await getLesson(id, lang);
            setScreen({ name: "lesson", lesson: l });
          }}
        />
      );
    }
    if (screen.name === "lesson") {
      return (
        <Lesson
          lang={lang}
          lesson={screen.lesson}
          onBack={async (courseId) => {
            const c = await getCourse(courseId, lang);
            setScreen({ name: "course-detail", course: c });
          }}
        />
      );
    }
    if (screen.name === "material-list") {
      return (
        <Materials
          lang={lang}
          user={user}
          materials={materials}
          onOpen={async (id) => {
            const m = await getMaterialModule(id, lang);
            setScreen({ name: "material-detail", module: m });
          }}
        />
      );
    }
    if (screen.name === "material-detail") {
      return (
        <MaterialDetailView
          lang={lang}
          module={screen.module}
          onBack={() => setScreen({ name: "material-list" })}
          onOpenTopic={async (id) => {
            const tp = await getMaterialTopic(id, lang);
            setScreen({ name: "material-topic", topic: tp });
          }}
        />
      );
    }
    if (screen.name === "material-topic") {
      return (
        <MaterialTopic
          lang={lang}
          topic={screen.topic}
          onBack={async (moduleId) => {
            const m = await getMaterialModule(moduleId, lang);
            setScreen({ name: "material-detail", module: m });
          }}
          onOpenFile={(file) => setScreen({ name: "file-viewer", file, topic: screen.topic })}
          onGoTests={() => setScreen({ name: "tests" })}
          onUpgrade={() => setScreen({ name: "premium" })}
        />
      );
    }
    if (screen.name === "file-viewer") {
      return (
        <FileViewer
          lang={lang}
          file={screen.file}
          onBack={() => setScreen({ name: "material-topic", topic: screen.topic })}
        />
      );
    }
    if (screen.name === "live-list") {
      return (
        <LiveList
          lang={lang}
          user={user}
          liveTests={liveTests}
          onJoin={async (id) => {
            // Yangi oqim: straight-join emas — avval live-detail (oraliq qadam).
            const test = await getLiveTest(id, lang);
            setScreen({ name: "live-detail", test });
          }}
          onDuel={() => setScreen({ name: "duel-intro" })}
        />
      );
    }
    if (screen.name === "live-detail") {
      return (
        <LiveDetail
          lang={lang}
          test={screen.test}
          onBack={() => setScreen({ name: "live-list" })}
          onJoin={async () => {
            const join = await joinLiveTest(screen.test.id);
            setScreen({ name: "live-play", test: screen.test, join });
          }}
        />
      );
    }
    if (screen.name === "live-play") {
      return (
        <LivePlay
          lang={lang}
          test={screen.test}
          join={screen.join}
          onBack={() => setScreen({ name: "live-list" })}
        />
      );
    }
    if (screen.name === "interaktiv") {
      return (
        <Interaktiv
          lang={lang}
          onGoCourses={() => setScreen({ name: "course-list" })}
          onGoSim={() => setScreen({ name: "sim-list" })}
          onGoDuel={() => setScreen({ name: "duel-intro" })}
          onGoPsycho={() => setScreen({ name: "psycho-intro" })}
          onGoTools={() => setScreen({ name: "tools" })}
          coursesCount={courses.length}
          simsCount={simulators.length}
        />
      );
    }
    if (screen.name === "tools") {
      return <ToolsScreen lang={lang} />;
    }
    if (screen.name === "duel-intro") {
      return (
        <DuelIntro
          lang={lang}
          onBack={() => setScreen({ name: "interaktiv" })}
          onStart={() => setScreen({ name: "duel-search" })}
        />
      );
    }
    if (screen.name === "duel-search") {
      return (
        <DuelSearch
          lang={lang}
          onReady={(start) => setScreen({ name: "duel-play", start })}
          onCancel={() => setScreen({ name: "interaktiv" })}
        />
      );
    }
    if (screen.name === "duel-play") {
      return (
        <DuelPlay
          lang={lang}
          start={screen.start}
          onDone={(r) => setScreen({ name: "duel-result", result: r })}
        />
      );
    }
    if (screen.name === "duel-result") {
      return (
        <DuelResultScreen
          lang={lang}
          result={screen.result}
          onBack={() => setScreen({ name: "interaktiv" })}
          onRematch={() => setScreen({ name: "duel-intro" })}
        />
      );
    }
    if (screen.name === "premium") {
      return (
        <Premium
          lang={lang}
          user={user}
          onChoose={(tier, planCode) => setScreen({ name: "payment", tier, planCode })}
          onContact={() => isAdmin(user) && setScreen({ name: "admin" })}
        />
      );
    }
    if (screen.name === "payment") {
      return <Payment lang={lang} tier={screen.tier} planCode={screen.planCode} />;
    }
    if (screen.name === "natijalar") {
      return (
        <Natijalar
          lang={lang}
          user={user}
          onOpenReview={(attemptId) => setScreen({ name: "attempt", attemptId, from: "natijalar" })}
        />
      );
    }
    if (screen.name === "reyting") {
      return (
        <Reyting lang={lang} user={user} onGoPrize={() => setScreen({ name: "prize-board" })} />
      );
    }
    if (screen.name === "prize-board") {
      return (
        <PrizeBoard
          lang={lang}
          userId={user?.id ?? ""}
          onBack={() => setScreen({ name: "reyting" })}
          onInvite={() => setScreen({ name: "profile" })}
        />
      );
    }
    if (screen.name === "certificates") {
      return (
        <Certificates
          lang={lang}
          onView={(cert) => setScreen({ name: "certificate-view", cert })}
          onVerify={(code) => setScreen({ name: "verify", code })}
        />
      );
    }
    if (screen.name === "certificate-view") {
      return (
        <CertificateView
          lang={lang}
          cert={screen.cert}
          onVerify={(code) => setScreen({ name: "verify", code })}
        />
      );
    }
    if (screen.name === "verify") {
      return <Verify lang={lang} code={screen.code} />;
    }
    if (screen.name === "settings") {
      return (
        <Settings
          lang={lang}
          theme={theme}
          haptics={haptics}
          synced={kv.cloudAvailable()}
          onChangeLang={changeLang}
          onSetTheme={(th) => th !== theme && applyTheme(th)}
          onSetHaptics={changeHaptics}
        />
      );
    }
    if (screen.name === "profile") {
      return (
        <Profile
          lang={lang}
          user={user}
          onGoSettings={() => {
            settingsReturnRef.current = screen;
            setScreen({ name: "settings" });
          }}
          onChangeLang={changeLang}
          onGoCertificates={() => setScreen({ name: "certificates" })}
          onGoPremium={() => setScreen({ name: "premium" })}
          onGoAdmin={() => isAdmin(user) && setScreen({ name: "admin" })}
          theme={theme}
          density={density}
          onToggleTheme={toggleTheme}
          onToggleDensity={toggleDensity}
          visualStyle={visualStyle}
          onChangeStyle={changeStyle}
        />
      );
    }
    if (screen.name === "admin" && isAdmin(user)) {
      return (
        <Admin
          lang={lang}
          onOpenList={(entity) => setScreen({ name: "admin-list", entity })}
          onOpenPayments={() => setScreen({ name: "admin-payments" })}
          onOpenPrize={() => setScreen({ name: "admin-prize" })}
          onOpenTools={() => setScreen({ name: "admin-tools" })}
        />
      );
    }
    if (screen.name === "admin-list" && isAdmin(user)) {
      return (
        <AdminList
          lang={lang}
          entity={screen.entity}
          onNew={() => {
            resetDraftQuestions(); // yangi test uchun savol qoralamasini tozalash
            setScreen({ name: "admin-form", entity: screen.entity });
          }}
          onEdit={(id) => setScreen({ name: "admin-form", entity: screen.entity, id })}
        />
      );
    }
    if (screen.name === "admin-form" && isAdmin(user)) {
      return (
        <AdminForm
          lang={lang}
          entity={screen.entity}
          id={screen.id}
          currentUserRole={user?.role}
          onQuestions={() =>
            setScreen({ name: "admin-questions", entity: screen.entity, id: screen.id })
          }
          onCancel={() => setScreen({ name: "admin-list", entity: screen.entity })}
        />
      );
    }
    if (screen.name === "admin-questions" && isAdmin(user)) {
      return (
        <AdminQuestions
          lang={lang}
          testId={screen.entity === "tests" ? screen.id : undefined}
          onDone={() => setScreen({ name: "admin-form", entity: screen.entity, id: screen.id })}
        />
      );
    }
    if (screen.name === "admin-prize" && isAdmin(user)) {
      return <AdminPrize lang={lang} />;
    }
    if (screen.name === "admin-tools" && isAdmin(user)) {
      return <AdminTools lang={lang} />;
    }
    if (screen.name === "admin-payments" && isAdmin(user)) {
      return <AdminPayments lang={lang} />;
    }
    // Bosh ekran — spec Home dashboard (eski tugmalar ro'yxati o'rniga).
    return (
      <>
        {/* [T2] Yakunlanmagan urinish taklifi — faqat bosh ekranda */}
        {resume && (
          <div
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 40,
              background: "rgba(0,0,0,.5)",
              display: "grid",
              placeItems: "center",
              padding: 24,
            }}
          >
            <div
              style={{
                width: "100%",
                maxWidth: 340,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 22,
                padding: 22,
                boxShadow: "0 24px 60px rgba(0,0,0,.35)",
                animation: "mpPop .3s ease both",
                textAlign: "center",
                color: "var(--text)",
              }}
            >
              <div style={{ fontSize: 34 }}>⏳</div>
              <div style={{ fontSize: 18, fontWeight: 850, marginTop: 6 }}>
                {t(lang, "resume_title")}
              </div>
              <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 6, lineHeight: 1.5 }}>
                {resume.title} —{" "}
                {t(lang, "resume_sub", {
                  answered: String(resume.answers?.length ?? 0),
                  total: String(resume.questions.length),
                })}
              </div>
              <button
                onClick={() => {
                  const a = resume;
                  setResume(null);
                  setScreen({ name: "test", attempt: a });
                }}
                style={{
                  width: "100%",
                  marginTop: 16,
                  border: "none",
                  borderRadius: 14,
                  background: "var(--brand)",
                  color: "#fff",
                  fontWeight: 800,
                  fontSize: 15,
                  padding: 14,
                  cursor: "pointer",
                }}
              >
                {t(lang, "resume_go")}
              </button>
              <button
                onClick={() => setResume(null)}
                style={{
                  width: "100%",
                  marginTop: 9,
                  border: "none",
                  borderRadius: 14,
                  background: "var(--surface-2)",
                  color: "var(--text)",
                  fontWeight: 700,
                  fontSize: 14,
                  padding: 13,
                  cursor: "pointer",
                }}
              >
                {t(lang, "resume_later")}
              </button>
            </div>
          </div>
        )}
        <Home
          lang={lang}
          user={user}
          tests={tests}
          liveTests={liveTests}
          courses={courses}
          simulators={simulators}
          materials={materials}
          onStartTest={async (id) => {
            const a = await startAttempt(id, lang);
            setScreen({ name: "test", attempt: a });
          }}
          onOpenReview={(attemptId) => setScreen({ name: "attempt", attemptId, from: "home" })}
          onPracticeModule={(moduleId, name) =>
            setScreen({ name: "tests", module: { id: moduleId, name } })
          }
          onStartMistakes={async () => {
            const a = await startMistakesPractice(lang);
            a.title = t(lang, "mist_run_title");
            setScreen({ name: "test", attempt: a });
          }}
          onOpenMistakes={() => setScreen({ name: "mistakes-list" })}
          onStartReview={async () => {
            const a = await startReviewSession(lang);
            a.title = t(lang, "rev_run_title");
            setScreen({ name: "test", attempt: a });
          }}
          onPathNode={async (kind, id) => {
            // [№17] Yo'l node'i → tegishli ekran (real kontent)
            if (kind === "test") {
              const a = await startAttempt(id, lang);
              setScreen({ name: "test", attempt: a });
            } else if (kind === "lesson") {
              const l = await getLesson(id, lang);
              setScreen({ name: "lesson", lesson: l });
            } else if (kind === "material") {
              const m = await getMaterialModule(id, lang);
              setScreen({ name: "material-detail", module: m });
            } else if (kind === "simulator") {
              const sim = simulators.find((x) => x.id === id);
              if (sim) setScreen({ name: "sim-intro", sim });
              else setScreen({ name: "sim-list" });
            }
          }}
          onOpenCourse={async (id) => {
            const c = await getCourse(id, lang);
            setScreen({ name: "course-detail", course: c });
          }}
          onOpenMaterial={async (id) => {
            const m = await getMaterialModule(id, lang);
            setScreen({ name: "material-detail", module: m });
          }}
          onGoProfile={() => setScreen({ name: "profile" })}
          onGoTests={() => setScreen({ name: "tests" })}
          onGoSim={() => setScreen({ name: "sim-list" })}
          onGoCourses={() => setScreen({ name: "course-list" })}
          onGoMaterials={() => setScreen({ name: "material-list" })}
          onGoLive={() => setScreen({ name: "live-list" })}
          onGoDuel={() => setScreen({ name: "duel-intro" })}
          onGoReyting={() => setScreen({ name: "reyting" })}
          onGoPremium={() => setScreen({ name: "premium" })}
        />
      </>
    );
  })();

  if (meta.immersive) return body;
  return (
    <Shell
      header={
        <Header
          showBack={meta.back}
          showBrand={meta.brand}
          title={meta.title}
          sub={meta.sub}
          lang={lang}
          onLang={changeLang}
          fullscreen={fullscreen}
          canFullscreen={supportsFullscreen()}
          onToggleFull={toggleFull}
          theme={theme}
          onToggleTheme={toggleTheme}
          onBack={() => void goBack()}
        />
      }
      nav={<BottomNav active={meta.tab} onSelect={onTab} lang={lang} />}
    >
      {body}
    </Shell>
  );
}

// ─────────────── Umumiy kichik komponentlar ───────────────
function BackButton({
  lang,
  onClick,
  label,
}: {
  lang: string;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button onClick={onClick} style={btn(colors.slate, { marginTop: 16 })}>
      ← {label ?? t(lang, "back")}
    </button>
  );
}

function LangSwitcher({
  lang,
  onChange,
  compact = false,
}: {
  lang: Lang;
  onChange: (l: Lang) => void;
  compact?: boolean;
}) {
  return (
    <div style={{ display: "flex", gap: 4 }}>
      {LANGS.map((l) => {
        const active = l === lang;
        return (
          <button
            key={l}
            onClick={() => onChange(l)}
            title={LANG_LABEL[l]}
            style={{
              border: `1px solid ${active ? colors.primary : colors.border}`,
              background: active ? colors.primary : colors.surface,
              color: active ? "#fff" : colors.text,
              borderRadius: 999,
              padding: compact ? "4px 8px" : "6px 12px",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              textTransform: "uppercase",
            }}
          >
            {l}
          </button>
        );
      })}
    </div>
  );
}

// ─────────────── Materiallar (M5) ───────────────
// [Group D] Materiallar ro'yxati (Materials), mavzu (MaterialTopic) va fayl
// ko'ruvchi (FileViewer) alohida screens/ fayllarga ko'chirildi (spec 1:1).
// Bu yerda faqat oraliq qadam — modul detali (mavzular ro'yxati) qoladi.
function MaterialDetailView({
  lang,
  module,
  onOpenTopic,
  onBack,
}: {
  lang: Lang;
  module: MaterialModuleDetail;
  onOpenTopic: (id: string) => void;
  onBack: () => void;
}) {
  // [C9/P7] CSS o'zgaruvchilar (var(--*)) — JS theme.ts `colors.*` yuklanish
  // vaqtida bir marta hisoblanib, Telegram Desktop dark mode'ni noto'g'ri aniqlab
  // matnni QORA qoldirardi. Boshqa material ekranlari kabi CSS var ishlatamiz.
  return (
    <div
      style={{ maxWidth: 640, margin: "0 auto", padding: "12px 16px 28px", color: "var(--text)" }}
    >
      <div style={{ fontSize: 18, fontWeight: 850, lineHeight: 1.3 }}>{module.name}</div>
      {module.description && (
        <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 5, lineHeight: 1.4 }}>
          {module.description}
        </div>
      )}
      {!module.hasAccess && (
        <div style={{ color: "#b45309", fontSize: 12.5, fontWeight: 700, marginTop: 8 }}>
          🔒 {t(lang, "premium_locked")}
        </div>
      )}
      <div style={{ fontSize: 13.5, fontWeight: 800, color: "var(--text)", margin: "18px 0 10px" }}>
        {t(lang, "topics_title")}
      </div>
      {module.topics.length === 0 && (
        <div style={{ opacity: 0.6, fontSize: 13, color: "var(--muted)" }}>
          {t(lang, "no_topics")}
        </div>
      )}
      {module.topics.map((tp) => (
        <button
          key={tp.id}
          onClick={() => onOpenTopic(tp.id)}
          style={{
            width: "100%",
            textAlign: "left",
            display: "flex",
            alignItems: "center",
            gap: 12,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 14,
            padding: "13px 14px",
            marginBottom: 9,
            cursor: "pointer",
            boxShadow: "var(--shadow)",
            fontFamily: "inherit",
            color: "var(--text)",
          }}
        >
          <span
            style={{
              width: 34,
              height: 34,
              flex: "none",
              borderRadius: 10,
              background: "var(--surface-2)",
              display: "grid",
              placeItems: "center",
              fontSize: 13,
              fontWeight: 900,
              color: "var(--material)",
            }}
          >
            {tp.order}
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span
              style={{
                display: "block",
                fontSize: 14,
                fontWeight: 750,
                color: "var(--text)",
                lineHeight: 1.3,
              }}
            >
              {tp.name}
            </span>
            <span style={{ display: "block", fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
              {tp.filesCount} {t(lang, "files_count")}
            </span>
          </span>
          <span style={{ color: "var(--faint)", fontSize: 20, flex: "none" }}>›</span>
        </button>
      ))}
      <button
        onClick={onBack}
        style={{
          width: "100%",
          marginTop: 12,
          border: "none",
          borderRadius: 13,
          background: "var(--surface-2)",
          color: "var(--text)",
          fontWeight: 700,
          fontSize: 13.5,
          padding: 12,
          cursor: "pointer",
          fontFamily: "inherit",
        }}
      >
        {t(lang, "back_to_materials")}
      </button>
    </div>
  );
}

function Center({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        fontFamily: "system-ui, -apple-system, sans-serif",
        gap: 6,
        padding: 24,
        textAlign: "center",
        color: colors.text,
      }}
    >
      {children}
    </div>
  );
}
