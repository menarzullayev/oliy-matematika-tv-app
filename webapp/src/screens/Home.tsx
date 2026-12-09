import { useEffect, useRef, useState } from "react";
import type { CSSProperties, TouchEvent as ReactTouchEvent } from "react";
import type { UserDto } from "@malakapro/shared";
import { isPracticeKind } from "@malakapro/shared";
import { Icon } from "../icons";
import { fmt } from "../theme";
import { t, bcp47 } from "../i18n";
import type { Lang } from "../i18n";
import {
  getUserStats,
  getLeaderboard,
  getDailyChallenge,
  getMyAttempts,
  getLiveLeaderboard,
  getReferral,
  getExamDate,
  setExamDate,
  getWeakTopics,
  getPracticeSummary,
  getAnnouncements,
  getQuests,
  claimQuests,
  getFreezeStatus,
  useFreeze,
  getActivityCalendar,
  getPath,
  getReadiness,
} from "../api";
import {
  getTelegram,
  haptic,
  checkHomeScreenStatus,
  addToHomeScreen,
  shareViaTelegram,
} from "../telegram";
import { UserAvatar } from "../UserAvatar";
import { fmtCountdown } from "./LiveList";
import type {
  ProfileStats,
  TestListItem,
  LiveTestListItem,
  UserLeaderboardRow,
  DailyChallenge,
  AttemptHistoryItem,
  FinishResult,
  CourseListItem,
  SimulatorListItem,
  MaterialModuleListItem,
  WeakTopics,
  Readiness,
  PracticeSummary,
  AnnouncementItem,
  QuestsState,
  FreezeStatus,
  ActivityCalendar,
  PathData,
} from "../types";

/**
 * Bosh ekran dashboard.
 * Profil hero + stat strip + hero CTA + module grid + live banner +
 * haftalik top-3 + premium banner.
 * INTEGRITY: barcha ko'rsatkichlar REAL server ma'lumotidan; yo'q bo'lsa halol
 * bo'sh-holat ("—" yoki widget yashiriladi) — soxta fallback YO'Q.
 */

const AVATAR_COLORS = ["#8b5cf6", "#2AABEE", "#ef4444", "#22c55e", "#f59e0b", "#6366f1"];

const MEDALS = ["🥇", "🥈", "🥉"];

/** Ism → bosh harflar (2 tagacha). */
function initialsOf(name?: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "🙂";
  const two = parts.slice(0, 2).map((p) => p[0]);
  return two.join("").toUpperCase();
}

/** Skeleton (shimmer) blok — faqat real so'rov davomida ko'rsatiladi (soxta data emas). */
function Shimmer({
  height,
  radius = 16,
  style,
}: {
  height: number;
  radius?: number;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        height,
        borderRadius: radius,
        background:
          "linear-gradient(90deg, var(--surface-2) 25%, var(--surface) 37%, var(--surface-2) 63%)",
        backgroundSize: "400% 100%",
        animation: "mpShimmer 1.4s ease infinite",
        ...style,
      }}
    />
  );
}

const PTR_TRIGGER = 64; // px — shu masofadan oshsa yangilash ishga tushadi

export interface HomeProps {
  lang: Lang;
  user: UserDto | null;
  tests: TestListItem[];
  liveTests: LiveTestListItem[];
  courses: CourseListItem[];
  simulators: SimulatorListItem[];
  materials: MaterialModuleListItem[];
  onStartTest: (id: string) => void;
  onOpenReview: (attemptId: string) => void;
  onOpenCourse: (id: string) => void;
  onOpenMaterial: (id: string) => void;
  onGoTests: () => void;
  /** [T30] zaif modul bo'yicha maqsadli mashq — filtrlangan test ro'yxati */
  onPracticeModule: (moduleId: string, name: string) => void;
  /** [TF-4] mashq markazi */
  onStartMistakes: () => void;
  /** [PAST] xatolar banki ro'yxati */
  onOpenMistakes: () => void;
  onStartReview: () => void;
  /** [№17] yo'l node'ini ochish */
  onPathNode: (kind: string, id: string) => void;
  onGoSim: () => void;
  onGoCourses: () => void;
  onGoMaterials: () => void;
  onGoLive: () => void;
  onGoDuel: () => void;
  onGoReyting: () => void;
  onGoPremium: () => void;
  onGoProfile: () => void;
}

export function Home(props: HomeProps) {
  const { lang, user, tests, liveTests, courses, simulators, materials } = props;
  const [stats, setStats] = useState<ProfileStats | null>(null);
  const [weekly, setWeekly] = useState<UserLeaderboardRow[]>([]);
  const [me, setMe] = useState<UserLeaderboardRow | null>(null);
  const [daily, setDaily] = useState<DailyChallenge | null>(null);
  const [lastAttempt, setLastAttempt] = useState<AttemptHistoryItem | null>(null);
  const [refCount, setRefCount] = useState<number | null>(null);
  const [refLink, setRefLink] = useState<string | null>(null);
  const [weak, setWeak] = useState<WeakTopics | null>(null);
  const [prac, setPrac] = useState<PracticeSummary | null>(null); // [TF-4] mashq markazi
  const [anns, setAnns] = useState<AnnouncementItem[]>([]); // [№21] e'lonlar
  const [quests, setQuests] = useState<QuestsState | null>(null); // [№15]
  const [freeze, setFreeze] = useState<FreezeStatus | null>(null); // [№20]
  const [cal, setCal] = useState<ActivityCalendar | null>(null); // [№23]
  const [path, setPath] = useState<PathData | null>(null); // [№17] tayyorgarlik yo'li
  const [claiming, setClaiming] = useState(false);
  const [freezing, setFreezing] = useState(false);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [examDate, setExamDateState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [st, wk, all, dc, atts, ref, exam, wt, rd, ps, an, qs, fz, cl, pth] =
          await Promise.all([
            getUserStats(),
            getLeaderboard("week"),
            getLeaderboard("all"),
            getDailyChallenge(),
            getMyAttempts(),
            getReferral(),
            getExamDate(),
            getWeakTopics(lang),
            getReadiness(),
            getPracticeSummary().catch(() => null), // [TF-4]
            getAnnouncements(lang).catch(() => []), // [№21]
            getQuests().catch(() => null), // [№15]
            getFreezeStatus().catch(() => null), // [№20]
            getActivityCalendar().catch(() => null), // [№23]
            getPath(lang).catch(() => null), // [№17]
          ]);
        if (!alive) return;
        setStats(st);
        setWeekly(wk.leaderboard);
        setMe(all.leaderboard.find((r) => r.userId === user?.id) ?? null);
        setDaily(dc);
        // [Y1] Mashq (practice/mistakes/review) urinishi "oxirgi test natijasi" EMAS —
        // aks holda Home eng ko'rinadigan joyda mashqni baholangan natija deb ko'rsatardi.
        setLastAttempt(
          atts.find((a) => a.status === "completed" && a.finishedAt && !isPracticeKind(a.kind)) ??
            null,
        );
        setRefCount(ref.count);
        setRefLink(ref.link);
        setExamDateState(exam.date);
        setWeak(wt);
        setReadiness(rd);
        setPrac(ps);
        setAnns(an);
        setQuests(qs);
        setFreeze(fz);
        setCal(cl);
        setPath(pth);
      } catch {
        /* real ma'lumot yuklanmadi — halol bo'sh-holat qoladi */
      } finally {
        if (alive) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [user?.id, refreshTick]);

  // ── №13: o'tgan live'дагi REAL o'rin (faqat qatnashgan bo'lsa) ──
  const [pastLive, setPastLive] = useState<{ name: string; rank: number } | null>(null);
  useEffect(() => {
    const finished = liveTests.find((lt) => lt.sessionStatus === "finished");
    if (!finished || !user?.id) return;
    let alive = true;
    void getLiveLeaderboard(finished.id)
      .then((board) => {
        if (!alive) return;
        const row = board.leaderboard.find((r) => r.userId === user.id);
        if (row) setPastLive({ name: finished.name, rank: row.rank });
      })
      .catch(() => {
        /* natija yuklanmadi — karta chiqmaydi */
      });
    return () => {
      alive = false;
    };
  }, [liveTests, user?.id, refreshTick]);

  // ── №12: pull-to-refresh (scroll konteyner tepasida pastga tortish) ──
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragStartY = useRef<number | null>(null);
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  function scrollParentTop(): number {
    const sc = rootRef.current?.closest(".noscroll");
    return sc ? sc.scrollTop : 0;
  }
  function onTouchStart(e: ReactTouchEvent) {
    dragStartY.current = scrollParentTop() <= 0 ? e.touches[0].clientY : null;
  }
  function onTouchMove(e: ReactTouchEvent) {
    if (dragStartY.current === null || refreshing) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (dy > 0 && scrollParentTop() <= 0) setPull(Math.min(dy * 0.4, 90));
    else setPull(0);
  }
  function onTouchEnd() {
    if (pull >= PTR_TRIGGER && !refreshing) {
      setRefreshing(true);
      haptic("light");
      setRefreshTick((k) => k + 1);
    }
    setPull(0);
    dragStartY.current = null;
  }

  // ── №10: addToHomeScreen taklifi (3-sessiyadan, bir martalik, faqat "missed") ──
  const [showA2hs, setShowA2hs] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem("mp_a2hs_done") === "1") return;
      if (Number(localStorage.getItem("mp_sessions") ?? "0") < 3) return;
    } catch {
      return;
    }
    checkHomeScreenStatus((s) => {
      if (s === "missed") setShowA2hs(true);
    });
  }, []);
  function dismissA2hs(add: boolean) {
    if (add) addToHomeScreen();
    try {
      localStorage.setItem("mp_a2hs_done", "1");
    } catch {
      /* localStorage yo'q */
    }
    setShowA2hs(false);
  }

  // ── №13: live banner uchun jonli countdown (faqat kelgusi live bo'lsa tick) ──
  const upcomingLive = liveTests[0];
  const upcomingStart = upcomingLive?.scheduledTime
    ? new Date(upcomingLive.scheduledTime).getTime()
    : null;
  const [nowTs, setNowTs] = useState(() => Date.now());
  useEffect(() => {
    if (!upcomingStart || upcomingStart <= Date.now()) return;
    const iv = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [upcomingStart]);

  // ── №1: vaqtga mos salomlashish + chala kurs (REAL progress, backend'дан kelgan) ──
  const hour = new Date().getHours();
  const greetKey = hour < 12 ? "h_greet_morning" : hour < 18 ? "h_greet_day" : "h_greet_evening";
  const continueCourse = courses.find((c) => c.completedCount > 0 && c.percentage < 100) ?? null;

  // ── №2: boshlang'ich qadamlar checklist'i — har qadam REAL server holatidan ──
  const [clDismissed, setClDismissed] = useState(() => {
    try {
      return localStorage.getItem("mp_cl_done") === "1";
    } catch {
      return true;
    }
  });
  const clSteps =
    stats === null
      ? []
      : [
          {
            key: "test",
            label: t(lang, "h_cta_first_test"),
            done: stats.testsCompleted > 0,
            go: props.onGoTests,
          },
          {
            key: "sim",
            label: t(lang, "cl_sim"),
            done: stats.simulatorsCompleted > 0,
            go: props.onGoSim,
          },
          {
            key: "lesson",
            label: t(lang, "cl_lesson"),
            done: stats.lessonsCompleted > 0,
            go: props.onGoCourses,
          },
          {
            key: "cert",
            label: t(lang, "get_cert"),
            done: stats.certificates > 0,
            go: props.onGoTests,
          },
          {
            key: "ref",
            label: t(lang, "cl_ref"),
            done: (refCount ?? 0) > 0,
            go: props.onGoProfile,
          },
        ];
  const clDone = clSteps.filter((s) => s.done).length;
  const showChecklist = !clDismissed && clSteps.length > 0 && clDone < clSteps.length;
  function dismissChecklist() {
    try {
      localStorage.setItem("mp_cl_done", "1");
    } catch {
      /* localStorage yo'q */
    }
    setClDismissed(true);
  }

  // ── №4: streak "xavf ostida" (real: seriya bor, bugungi vazifa bajarilmagan, kech) +
  //        milestone (7/30/100) bir martalik nishonlash ──
  const streakVal = stats?.streak ?? 0;
  const todayActive = quests ? quests.quests.some((q) => q.progress > 0) : daily?.done === true;
  const streakAtRisk = streakVal > 0 && !todayActive && hour >= 18;
  const MILESTONES = [7, 30, 100];
  const [milestone, setMilestone] = useState<number | null>(null);
  useEffect(() => {
    if (!stats) return;
    const hit = MILESTONES.find((m) => stats.streak === m);
    if (!hit) return;
    try {
      const k = `mp_streak_ms_${hit}`;
      if (localStorage.getItem(k) === "1") return;
      localStorage.setItem(k, "1");
      setMilestone(hit);
      haptic("success");
    } catch {
      /* localStorage yo'q */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [stats]);

  // ── №5: attestatsiya sanasi — foydalanuvchi O'ZI kiritadi (countdown yoki taklif) ──
  const [examEditing, setExamEditing] = useState(false);
  const [examInput, setExamInput] = useState("");
  const examDays = (() => {
    if (!examDate) return null;
    const d = new Date(examDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    d.setHours(0, 0, 0, 0);
    return Math.round((d.getTime() - today.getTime()) / 86400000);
  })();
  async function saveExamDate() {
    if (!examInput) return;
    try {
      const r = await setExamDate(new Date(`${examInput}T00:00:00`).toISOString());
      setExamDateState(r.date);
      setExamEditing(false);
      haptic("success");
    } catch {
      /* xato toast markaziy req() orqali ko'rsatiladi */
    }
  }

  // ── №8: global qidiruv v1 — mavjud ro'yxatlar bo'ylab sarlavha filtri (client-side) ──
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const searchResults =
    q.length < 2
      ? []
      : [
          ...tests
            .filter((x) => x.title.toLowerCase().includes(q))
            .map((x) => ({
              type: "test" as const,
              id: x.id,
              title: x.title,
              icon: "tests",
              color: "#2AABEE",
            })),
          ...courses
            .filter((x) => x.title.toLowerCase().includes(q))
            .map((x) => ({
              type: "course" as const,
              id: x.id,
              title: x.title,
              icon: "courses",
              color: "#22c55e",
            })),
          ...materials
            .filter((x) => x.name.toLowerCase().includes(q))
            .map((x) => ({
              type: "material" as const,
              id: x.id,
              title: x.name,
              icon: "materials",
              color: "#14b8a6",
            })),
          ...simulators
            .filter((x) => x.name.toLowerCase().includes(q))
            .map((x) => ({
              type: "sim" as const,
              id: x.id,
              title: x.name,
              icon: "sim",
              color: "#8b5cf6",
            })),
        ].slice(0, 8);
  function openSearchResult(r: (typeof searchResults)[number]) {
    haptic("light");
    setQuery("");
    if (r.type === "test") {
      const item = tests.find((x) => x.id === r.id);
      const accessible = canAccessPremium || item?.tier === "free" || item?.isDemo;
      if (accessible) props.onStartTest(r.id);
      else props.onGoPremium();
    } else if (r.type === "course") props.onOpenCourse(r.id);
    else if (r.type === "material") props.onOpenMaterial(r.id);
    else props.onGoSim();
  }

  // ── profile hero ma'lumotlari (REAL yoki halol "—") ──
  const name = user?.fullName || "Oliy Matematika TV";
  const initials = initialsOf(user?.fullName);
  const [photoBroken, setPhotoBroken] = useState(false);
  const photoUrl = getTelegram()?.initDataUnsafe?.user?.photo_url;
  const showPhoto = Boolean(photoUrl) && !photoBroken;
  const role =
    user?.role === "admin"
      ? t(lang, "role_admin")
      : user?.role === "superadmin"
        ? t(lang, "role_superadmin")
        : t(lang, "role_user");
  const pointsLabel = me ? fmt(me.totalScore) : "—";
  const rankLabel = me ? `#${me.rank}` : "—";
  const avgLabel = stats && stats.testsCompleted > 0 ? `${stats.avgPercent}%` : "—"; // testCompleted=0 bo'lsa "0%" emas — halol "—"
  const streak = stats?.streak ?? 0; // real ketma-ket faoliyat kunlari (server derived)

  // ── hero: BITTA joy — real kunlik vazifa (avval bu yerda soxta "daraja"
  // formulasi asosidagi halqa/LV nishonchasi bor edi, olib tashlandi; va
  // pastda ALOHIDA, ikkinchi "bugungi vazifa" kartasi bor edi — birlashtirildi) ──
  // Bug tuzatish: avval doim tests[0] (eng yangi test) taklif qilinardi —
  // agar u premium bo'lsa va foydalanuvchi kira olmasa, "Boshlash" bosilganda
  // backend 403 qaytarar, tugma "ishlamayotgandek" ko'rinardi. Endi FAQAT
  // haqiqatan kira oladigan (bepul/demo yoki premium huquqi bor) testni
  // taklif qilamiz — backend'ning xuddi shu paywall mantig'i bilan mos.
  const canAccessPremium =
    user?.isPremium === true || user?.role === "admin" || user?.role === "superadmin";
  const firstTest = tests.find((tst) => canAccessPremium || tst.tier === "free" || tst.isDemo);
  const dailyDone = daily?.done === true;
  const heroIsTest = !dailyDone && !!firstTest;
  const hero = dailyDone
    ? {
        accent: "#22c55e",
        badge: t(lang, "h_daily").toUpperCase(),
        title: t(lang, "h_daily_done"),
        sub: "",
        cta: t(lang, "h_seeall"),
        onCta: props.onGoTests,
        style: {
          background: "linear-gradient(120deg,#22c55e,#16a34a)",
          boxShadow: "0 12px 28px rgba(34,197,94,.34)",
        } as CSSProperties,
      }
    : heroIsTest
      ? {
          accent: "#2AABEE",
          badge: t(lang, "h_daily").toUpperCase(),
          title: firstTest.title,
          sub: `${daily ? `${daily.completedToday}/${daily.target} ${t(lang, "h_daily_test").toLowerCase()} · ` : ""}${firstTest.questionCount} ${t(lang, "questions_count")}${firstTest.timeLimit ? ` · ${firstTest.timeLimit} ${t(lang, "minutes_short")}` : ""}`,
          cta: t(lang, "h_start_cta"),
          onCta: () => props.onStartTest(firstTest.id),
          style: {
            background: "linear-gradient(120deg,#2AABEE,#1f8fca)",
            boxShadow: "0 12px 28px rgba(42,171,238,.34)",
          } as CSSProperties,
        }
      : {
          accent: "#f59e0b",
          badge: "PRO",
          title: t(lang, "h_gopro"),
          sub: t(lang, "h_pro_benefit"),
          cta: t(lang, "h_pro_cta"),
          onCta: props.onGoPremium,
          style: {
            background: "linear-gradient(120deg,#f59e0b,#f97316)",
            boxShadow: "0 12px 28px rgba(245,158,11,.34)",
          } as CSSProperties,
        };

  // ── module grid (spec 3391-3405) ──
  const modules: { key: string; label: string; color: string; onOpen: () => void }[] = [
    { key: "tests", label: t(lang, "m_tests"), color: "#2AABEE", onOpen: props.onGoTests },
    { key: "sim", label: t(lang, "m_sim"), color: "#8b5cf6", onOpen: props.onGoSim },
    { key: "live", label: t(lang, "m_live"), color: "#ef4444", onOpen: props.onGoLive },
    { key: "duel", label: t(lang, "m_duel"), color: "#6366f1", onOpen: props.onGoDuel },
    { key: "courses", label: t(lang, "m_courses"), color: "#22c55e", onOpen: props.onGoCourses },
    {
      key: "materials",
      label: t(lang, "m_materials"),
      color: "#14b8a6",
      onOpen: props.onGoMaterials,
    },
    { key: "reyting", label: t(lang, "m_reyting"), color: "#f59e0b", onOpen: props.onGoReyting },
    { key: "premium", label: t(lang, "m_premium"), color: "#f59e0b", onOpen: props.onGoPremium },
  ];

  // ── weekly top-3 (REAL reyting; bo'sh bo'lsa halol bo'sh-holat) ──
  const topRows = weekly.slice(0, 3).map((r, idx) => ({
    rank: r.rank,
    userId: r.userId,
    ini: initialsOf(r.fullName ?? r.userId),
    name: r.fullName ?? r.userId.slice(0, 8),
    score: r.totalScore,
    av: AVATAR_COLORS[idx % AVATAR_COLORS.length],
  }));

  // ── live banner (faqat REAL jonli test mavjud bo'lsa ko'rsatiladi) ──
  // №13: boshlanishiga <24 soat qolganda jonli countdown, aks holda sana; faol bo'lsa "Jonli".
  const liveItem = upcomingLive;
  const liveWhen = (() => {
    if (!liveItem?.scheduledTime) return "";
    if (liveItem.sessionStatus === "active") return t(lang, "live_now");
    const ms = (upcomingStart ?? 0) - nowTs;
    if (ms > 0 && ms < 24 * 3600 * 1000) return `${t(lang, "live_starts_in")} ${fmtCountdown(ms)}`;
    return new Date(liveItem.scheduledTime).toLocaleString(bcp47(lang), {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  })();

  const statCell: CSSProperties = {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: 14,
    padding: 10,
    textAlign: "center",
    boxShadow: "var(--shadow)",
  };

  return (
    <div
      ref={rootRef}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      style={{ padding: "2px 16px 96px", maxWidth: 560, margin: "0 auto" }}
    >
      {/* ── №12: pull-to-refresh indikatori ── */}
      {(pull > 0 || refreshing) && (
        <div
          style={{
            height: refreshing ? 40 : pull,
            display: "grid",
            placeItems: "center",
            overflow: "hidden",
            transition: refreshing ? "height .2s ease" : undefined,
          }}
        >
          <div
            style={{
              width: 22,
              height: 22,
              border: "2.5px solid var(--surface-2)",
              borderTopColor: "var(--brand)",
              borderRadius: "50%",
              opacity: refreshing ? 1 : Math.min(1, pull / PTR_TRIGGER),
              animation: refreshing ? "mpSpin .8s linear infinite" : undefined,
              transform: refreshing ? undefined : `rotate(${pull * 3}deg)`,
            }}
          />
        </div>
      )}
      {/* ── profile hero ── */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          margin: "4px 0 14px",
          animation: "mpRise .4s ease both",
        }}
      >
        <div
          style={{
            width: 58,
            height: 58,
            flex: "none",
            borderRadius: "50%",
            background: "linear-gradient(135deg,#2AABEE,#6366f1)",
            display: "grid",
            placeItems: "center",
            color: "#fff",
            fontWeight: 800,
            fontSize: 19,
            overflow: "hidden",
          }}
        >
          {showPhoto ? (
            <img
              src={photoUrl}
              alt=""
              onError={() => setPhotoBroken(true)}
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          ) : (
            initials
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t(lang, greetKey)}</div>
          <div
            style={{
              fontSize: 18,
              fontWeight: 750,
              lineHeight: 1.15,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {name}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{role}</div>
        </div>
        {/* №4: streak plitkasi — xavf rejimida qizil + pulse + bosilsa testlarga */}
        <button
          onClick={() => {
            haptic("light");
            props.onGoTests();
          }}
          style={{
            flex: "none",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 1,
            background: streakAtRisk
              ? "linear-gradient(135deg,#fee2e2,#fecaca)"
              : "linear-gradient(135deg,#fff4e0,#ffe6c2)",
            border: streakAtRisk ? "1px solid #fca5a5" : "1px solid #ffd699",
            borderRadius: 14,
            padding: "7px 11px",
            cursor: "pointer",
            animation: streakAtRisk ? "mpPulse 1.6s infinite" : undefined,
          }}
        >
          <div
            style={{
              animation: "mpFlame 1.6s ease-in-out infinite",
              height: 20,
              display: "grid",
              placeItems: "center",
            }}
          >
            <svg
              viewBox="0 0 24 24"
              width="19"
              height="19"
              fill="none"
              stroke={streakAtRisk ? "#b91c1c" : "#b45309"}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3c3 4 5 6 5 9a5 5 0 0 1-10 0c0-1.6.6-3 1.6-4 .3 1.2 1 2 2 2.3C10.4 8 10.8 5.6 12 3z" />
            </svg>
          </div>
          <div
            style={{
              fontSize: 15,
              fontWeight: 800,
              color: streakAtRisk ? "#b91c1c" : "#b45309",
              lineHeight: 1,
            }}
          >
            {streak}
          </div>
          <div
            style={{
              fontSize: 9,
              fontWeight: 700,
              color: streakAtRisk ? "#b91c1c" : "#b45309",
              textTransform: "uppercase",
              letterSpacing: ".3px",
            }}
          >
            {t(lang, "h_days")}
          </div>
        </button>
      </div>

      {/* №4: milestone nishonlash (bir martalik) */}
      {milestone !== null && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            background: "linear-gradient(120deg,#f59e0b,#f97316)",
            borderRadius: 14,
            padding: "11px 14px",
            marginBottom: 12,
            boxShadow: "0 8px 20px rgba(245,158,11,.3)",
            animation: "mpPop .5s ease both",
          }}
        >
          <span style={{ fontSize: 20 }}>🏆</span>
          <span style={{ flex: 1, fontSize: 13.5, fontWeight: 800, color: "#fff" }}>
            {t(lang, "st_milestone", { n: milestone })}
          </span>
          <button
            onClick={() => setMilestone(null)}
            aria-label="Yopish"
            style={{
              border: "none",
              background: "none",
              color: "rgba(255,255,255,.85)",
              fontSize: 15,
              cursor: "pointer",
              padding: 2,
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* №4: xavf banneri — faqat real xavf holatida (seriya bor, bugun bajarilmagan, kech) */}
      {streakAtRisk && (
        <button
          onClick={() => {
            haptic("light");
            props.onGoTests();
          }}
          style={{
            width: "100%",
            display: "flex",
            alignItems: "center",
            gap: 9,
            background: "color-mix(in srgb, var(--live) 10%, transparent)",
            border: "1px solid color-mix(in srgb, var(--live) 35%, transparent)",
            color: "var(--live)",
            borderRadius: 13,
            padding: "9px 13px",
            marginBottom: 12,
            fontSize: 12.5,
            fontWeight: 750,
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <Icon name="flame" color="var(--live)" size={16} />
          {t(lang, "st_risk")}
        </button>
      )}

      {/* №5: attestatsiya countdown / sana kiritish taklifi */}
      {!loading && (
        <div style={{ marginBottom: 14 }}>
          {examDate && examDays !== null && examDays >= 0 && !examEditing ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 11,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: "11px 14px",
                boxShadow: "var(--shadow)",
              }}
            >
              <div
                style={{
                  width: 38,
                  height: 38,
                  flex: "none",
                  borderRadius: 12,
                  background: "color-mix(in srgb, var(--duel) 14%, transparent)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon name="clock" color="var(--duel)" size={20} />
              </div>
              <div style={{ flex: 1, fontSize: 13.5, fontWeight: 800 }}>
                {examDays === 0 ? t(lang, "ex_today") : t(lang, "ex_days_left", { n: examDays })}
              </div>
              <button
                onClick={() => {
                  setExamInput(examDate.slice(0, 10));
                  setExamEditing(true);
                }}
                style={{
                  border: "none",
                  background: "none",
                  color: "var(--brand)",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {t(lang, "ex_change")}
              </button>
            </div>
          ) : (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                background: "var(--surface)",
                border: "1px dashed var(--border-2)",
                borderRadius: 14,
                padding: "10px 13px",
              }}
            >
              <Icon name="clock" color="var(--muted)" size={18} />
              <span style={{ flex: 1, fontSize: 12.5, color: "var(--muted)", fontWeight: 650 }}>
                {t(lang, "ex_set_title")}
              </span>
              <input
                type="date"
                value={examInput}
                onChange={(e) => setExamInput(e.target.value)}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 9,
                  padding: "5px 7px",
                  fontSize: 12,
                  background: "var(--surface-2)",
                  color: "var(--text)",
                  fontFamily: "inherit",
                }}
              />
              <button
                onClick={() => void saveExamDate()}
                disabled={!examInput}
                style={{
                  border: "none",
                  background: examInput ? "var(--brand)" : "var(--surface-2)",
                  color: examInput ? "#fff" : "var(--faint)",
                  borderRadius: 9,
                  padding: "6px 12px",
                  fontSize: 12,
                  fontWeight: 750,
                  cursor: examInput ? "pointer" : "default",
                }}
              >
                {t(lang, "admin_save")}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── stat strip (№11: yuklanish davomida skeleton) ── */}
      {loading ? (
        <div
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 14 }}
        >
          <Shimmer height={56} radius={14} />
          <Shimmer height={56} radius={14} />
          <Shimmer height={56} radius={14} />
        </div>
      ) : (
        <div
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 14 }}
        >
          <div style={statCell}>
            <div style={{ fontSize: 19, fontWeight: 800, color: "var(--brand)" }}>
              {pointsLabel}
            </div>
            <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 1 }}>
              {t(lang, "h_points")}
            </div>
          </div>
          <div style={statCell}>
            <div style={{ fontSize: 19, fontWeight: 800, color: "var(--gold)" }}>{rankLabel}</div>
            <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 1 }}>
              {t(lang, "h_rank")}
            </div>
          </div>
          <div style={statCell}>
            <div style={{ fontSize: 19, fontWeight: 800, color: "var(--sim)" }}>{avgLabel}</div>
            <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 1 }}>
              {t(lang, "h_avg")}
            </div>
          </div>
        </div>
      )}

      {/* ── №19: tayyorgarlik ko'rsatkichi — ochiq formulali faoliyat-agregat (prognoz emas) ── */}
      {readiness?.ready === true && readiness.score !== undefined && (
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: "13px 14px",
            marginBottom: 14,
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 13.5, fontWeight: 800 }}>{t(lang, "rd_title")}</span>
                <span style={{ fontSize: 10, color: "var(--faint)" }}>{t(lang, "rd_formula")}</span>
              </div>
              <div
                style={{
                  height: 7,
                  borderRadius: 999,
                  background: "var(--surface-2)",
                  marginTop: 8,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${readiness.score}%`,
                    background:
                      readiness.score >= 70
                        ? "var(--green)"
                        : readiness.score >= 40
                          ? "var(--gold)"
                          : "var(--live)",
                    borderRadius: 999,
                    transition: "width .4s ease",
                  }}
                />
              </div>
              <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 6 }}>
                {t(lang, "rd_coverage", {
                  covered: readiness.modulesCovered ?? 0,
                  total: readiness.modulesTotal ?? 0,
                })}
                {" · "}
                {t(lang, "avg_accuracy")}: {readiness.accuracy}%
              </div>
            </div>
            <div
              style={{
                flex: "none",
                fontSize: 26,
                fontWeight: 900,
                color:
                  readiness.score >= 70
                    ? "var(--green-d)"
                    : readiness.score >= 40
                      ? "var(--gold)"
                      : "var(--live)",
              }}
            >
              {readiness.score}%
            </div>
          </div>
        </div>
      )}
      {readiness?.ready === false && readiness.testsCompleted > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 9,
            border: "1px dashed var(--border-2)",
            borderRadius: 13,
            padding: "9px 13px",
            marginBottom: 14,
            color: "var(--muted)",
            fontSize: 12,
          }}
        >
          <Icon name="trendUp" color="var(--faint)" size={15} />
          {t(lang, "rd_locked", { n: readiness.minTests, done: readiness.testsCompleted })}
        </div>
      )}

      {/* ── №9: yangi foydalanuvchi uchun harakatga undov ("—" passiv qolmasin) ── */}
      {!loading && stats?.testsCompleted === 0 && (
        <button
          onClick={() => {
            haptic("light");
            props.onGoTests();
          }}
          style={{
            width: "100%",
            border: "1px dashed var(--brand)",
            background: "color-mix(in srgb, var(--brand) 7%, transparent)",
            color: "var(--brand)",
            borderRadius: 13,
            padding: "10px 12px",
            fontSize: 13,
            fontWeight: 750,
            cursor: "pointer",
            marginTop: -6,
            marginBottom: 14,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
          }}
        >
          {t(lang, "h_cta_first_test")}
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      )}

      {/* ── hero CTA (№11: skeleton) ── */}
      {loading ? (
        <Shimmer height={150} radius={20} />
      ) : (
        <div style={{ borderRadius: 20, padding: 16, cursor: "pointer", ...hero.style }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 7 }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                letterSpacing: ".4px",
                textTransform: "uppercase",
                background: "rgba(255,255,255,.22)",
                color: "#fff",
                padding: "3px 9px",
                borderRadius: 999,
              }}
            >
              {hero.badge}
            </span>
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: "#fff", lineHeight: 1.15 }}>
            {hero.title}
          </div>
          {hero.sub && (
            <div style={{ fontSize: 12.5, color: "rgba(255,255,255,.85)", marginTop: 3 }}>
              {hero.sub}
            </div>
          )}
          <button
            onClick={() => {
              haptic("light");
              hero.onCta();
            }}
            style={{
              marginTop: 13,
              width: "100%",
              border: "none",
              borderRadius: 13,
              background: "#fff",
              color: hero.accent,
              fontWeight: 800,
              fontSize: 14.5,
              padding: 12,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 7,
              boxShadow: "0 6px 16px rgba(0,0,0,.14)",
            }}
          >
            {hero.cta}
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      )}

      {/* ── №1: chala kursni davom ettirish (REAL backend progress) ── */}
      {continueCourse && (
        <button
          onClick={() => {
            haptic("light");
            props.onOpenCourse(continueCourse.id);
          }}
          style={{
            marginTop: 14,
            width: "100%",
            textAlign: "left",
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: 14,
            display: "flex",
            alignItems: "center",
            gap: 12,
            cursor: "pointer",
            boxShadow: "var(--shadow)",
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              flex: "none",
              borderRadius: 13,
              background: "color-mix(in srgb, var(--course) 14%, transparent)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <Icon name="courses" color="var(--course)" size={22} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 11,
                fontWeight: 750,
                color: "var(--muted)",
                textTransform: "uppercase",
                letterSpacing: 0.3,
              }}
            >
              {t(lang, "resume_lesson")}
            </div>
            <div
              style={{
                fontSize: 13.5,
                fontWeight: 750,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                marginTop: 2,
              }}
            >
              {continueCourse.title}
            </div>
            <div
              style={{
                height: 5,
                borderRadius: 999,
                background: "var(--surface-2)",
                marginTop: 7,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  height: "100%",
                  width: `${continueCourse.percentage}%`,
                  background: "var(--course)",
                  borderRadius: 999,
                }}
              />
            </div>
          </div>
          <span style={{ flex: "none", fontSize: 14, fontWeight: 850, color: "var(--course)" }}>
            {continueCourse.percentage}%
          </span>
        </button>
      )}

      {/* ── №2: boshlang'ich qadamlar (har qadam REAL server holatidan; hammasi bajarilsa yo'qoladi) ── */}
      {showChecklist && (
        <div
          style={{
            marginTop: 14,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: "12px 14px",
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 9 }}>
            <span style={{ flex: 1, fontSize: 13.5, fontWeight: 800 }}>{t(lang, "cl_title")}</span>
            <span style={{ fontSize: 12, fontWeight: 750, color: "var(--brand)" }}>
              {clDone}/{clSteps.length}
            </span>
            <button
              onClick={dismissChecklist}
              aria-label="Yopish"
              style={{
                border: "none",
                background: "none",
                color: "var(--faint)",
                fontSize: 14,
                cursor: "pointer",
                padding: 2,
              }}
            >
              ✕
            </button>
          </div>
          <div
            style={{
              height: 5,
              borderRadius: 999,
              background: "var(--surface-2)",
              marginBottom: 10,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${(clDone / clSteps.length) * 100}%`,
                background: "var(--brand)",
                borderRadius: 999,
                transition: "width .3s ease",
              }}
            />
          </div>
          {clSteps.map((s) => (
            <button
              key={s.key}
              onClick={() => {
                if (s.done) return;
                haptic("light");
                s.go();
              }}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 9,
                border: "none",
                background: "none",
                padding: "6px 0",
                cursor: s.done ? "default" : "pointer",
                textAlign: "left",
              }}
            >
              <span
                style={{
                  width: 19,
                  height: 19,
                  flex: "none",
                  borderRadius: "50%",
                  border: s.done ? "none" : "2px solid var(--border-2)",
                  background: s.done ? "var(--green)" : "transparent",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                {s.done && (
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#fff"
                    strokeWidth="3.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                )}
              </span>
              <span
                style={{
                  flex: 1,
                  fontSize: 13,
                  fontWeight: 650,
                  color: s.done ? "var(--faint)" : "var(--text)",
                  textDecoration: s.done ? "line-through" : "none",
                }}
              >
                {s.label}
              </span>
              {!s.done && (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--faint)"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 6l6 6-6 6" />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}

      {/* ── №8: global qidiruv v1 (mavjud ro'yxatlar bo'ylab sarlavha filtri) ── */}
      <div style={{ position: "relative", marginTop: 18 }}>
        <div
          style={{
            position: "absolute",
            left: 12,
            top: "50%",
            transform: "translateY(-50%)",
            pointerEvents: "none",
          }}
        >
          <Icon name="search" color="var(--faint)" size={17} />
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(lang, "gs_ph")}
          style={{
            width: "100%",
            border: "1px solid var(--border)",
            borderRadius: 13,
            padding: "11px 12px 11px 38px",
            fontSize: 13.5,
            background: "var(--surface)",
            color: "var(--text)",
            outline: "none",
            fontFamily: "inherit",
            boxShadow: "var(--shadow)",
          }}
        />
      </div>
      {q.length >= 2 && (
        <div
          style={{
            marginTop: 8,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 14,
            overflow: "hidden",
            boxShadow: "var(--shadow)",
          }}
        >
          {searchResults.length === 0 && (
            <div
              style={{
                textAlign: "center",
                padding: "14px 12px",
                color: "var(--faint)",
                fontSize: 12.5,
              }}
            >
              {t(lang, "no_results")}
            </div>
          )}
          {searchResults.map((r) => (
            <button
              key={`${r.type}:${r.id}`}
              onClick={() => openSearchResult(r)}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 10,
                border: "none",
                borderBottom: "1px solid var(--border-2)",
                background: "none",
                padding: "10px 13px",
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <Icon name={r.icon} color={r.color} size={17} />
              <span
                style={{
                  flex: 1,
                  fontSize: 13,
                  fontWeight: 650,
                  color: "var(--text)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {r.title}
              </span>
              <span
                style={{
                  flex: "none",
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: r.color,
                  textTransform: "uppercase",
                }}
              >
                {t(
                  lang,
                  r.type === "test"
                    ? "m_tests"
                    : r.type === "course"
                      ? "m_courses"
                      : r.type === "material"
                        ? "m_materials"
                        : "m_sim",
                )}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* ── quick access grid ── */}
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          margin: "20px 2px 11px",
        }}
      >
        <div style={{ fontSize: 15, fontWeight: 750 }}>{t(lang, "h_quick")}</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 9 }}>
        {modules.map((m) => (
          <button
            key={m.key}
            onClick={() => {
              haptic("light");
              m.onOpen();
            }}
            style={{
              border: "1px solid var(--border)",
              background: "var(--surface)",
              borderRadius: 16,
              padding: "11px 5px 9px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 6,
              cursor: "pointer",
              boxShadow: "var(--shadow)",
              animation: "mpRise .4s ease both",
            }}
          >
            <Icon name={m.key} color={m.color} size={26} />
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                color: "var(--text)",
                lineHeight: 1.05,
                textAlign: "center",
              }}
            >
              {m.label}
            </span>
          </button>
        ))}
      </div>

      {/* ── №3: oxirgi test natijasi → to'liq tahlilga yo'l (faqat real urinish bo'lsa) ── */}
      {lastAttempt && (
        <button
          onClick={() => {
            haptic("light");
            // [T16] Sintetik FinishResult YO'Q — review ekrani xulosani serverdan oladi
            props.onOpenReview(lastAttempt.attemptId);
          }}
          style={{
            marginTop: 16,
            width: "100%",
            textAlign: "left",
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: 14,
            display: "flex",
            alignItems: "center",
            gap: 12,
            cursor: "pointer",
            boxShadow: "var(--shadow)",
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              flex: "none",
              borderRadius: 13,
              background: "color-mix(in srgb, var(--sim) 14%, transparent)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <Icon name="natijalar" color="var(--sim)" size={22} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 11,
                fontWeight: 750,
                color: "var(--muted)",
                textTransform: "uppercase",
                letterSpacing: 0.3,
              }}
            >
              {t(lang, "h_last_result")}
            </div>
            <div
              style={{
                fontSize: 13.5,
                fontWeight: 750,
                color: "var(--text)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                marginTop: 2,
              }}
            >
              {lastAttempt.testTitle}
            </div>
          </div>
          <div style={{ flex: "none", textAlign: "right" }}>
            <div
              style={{
                fontSize: 18,
                fontWeight: 850,
                color: lastAttempt.percentage >= 60 ? "var(--green-d)" : "var(--live)",
              }}
            >
              {lastAttempt.percentage}%
            </div>
            <div style={{ fontSize: 10.5, color: "var(--brand)", fontWeight: 700 }}>
              {t(lang, "review_answers")} →
            </div>
          </div>
        </button>
      )}

      {/* ── №16: zaif mavzular (real AnswerLog→Module agregatsiyasi; yetarli javob yo'q — halol yashirin) ── */}
      {weak?.ready === true && weak.topics.length > 0 && (
        <div
          style={{
            marginTop: 16,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: "13px 14px",
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 10 }}>
            <Icon name="target" color="var(--live)" size={16} />
            <span style={{ flex: 1, fontSize: 13.5, fontWeight: 800 }}>{t(lang, "wt_title")}</span>
          </div>
          {weak.topics.map((w) => (
            <div
              key={w.moduleId}
              onClick={() => {
                haptic("light");
                props.onPracticeModule(w.moduleId, w.name); // [T30] maqsadli mashq
              }}
              style={{ marginBottom: 9, cursor: "pointer" }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span
                  style={{
                    fontSize: 12.5,
                    fontWeight: 650,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {w.name}
                </span>
                <span
                  style={{
                    flex: "none",
                    fontSize: 12.5,
                    fontWeight: 800,
                    color: w.accuracy < 60 ? "var(--live)" : "var(--gold)",
                  }}
                >
                  {w.accuracy}% ›
                </span>
              </div>
              <div
                style={{
                  height: 5,
                  borderRadius: 999,
                  background: "var(--surface-2)",
                  marginTop: 4,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${w.accuracy}%`,
                    background: w.accuracy < 60 ? "var(--live)" : "var(--gold)",
                    borderRadius: 999,
                  }}
                />
              </div>
            </div>
          ))}
          <button
            onClick={() => {
              haptic("light");
              // [T30] eng zaif modul bo'yicha maqsadli mashq
              const w0 = weak.topics[0];
              if (w0) props.onPracticeModule(w0.moduleId, w0.name);
              else props.onGoTests();
            }}
            style={{
              width: "100%",
              marginTop: 4,
              border: "none",
              borderRadius: 11,
              background: "color-mix(in srgb, var(--live) 10%, transparent)",
              color: "var(--live)",
              fontWeight: 750,
              fontSize: 12.5,
              padding: 9,
              cursor: "pointer",
            }}
          >
            {t(lang, "wt_practice")} →
          </button>
        </div>
      )}
      {/* ── [№21] E'lon banneri — faol e'lon bo'lsa, dismiss localStorage ── */}
      {(() => {
        const ann = anns.find((a) => {
          try {
            return localStorage.getItem(`mp_ann_${a.id}`) !== "1";
          } catch {
            return true;
          }
        });
        if (!ann) return null;
        return (
          <div
            style={{
              marginTop: 16,
              display: "flex",
              gap: 11,
              alignItems: "flex-start",
              background:
                "linear-gradient(120deg, color-mix(in srgb, var(--brand) 14%, var(--surface)), var(--surface))",
              border: "1px solid color-mix(in srgb, var(--brand) 30%, var(--border))",
              borderRadius: 16,
              padding: "13px 14px",
              boxShadow: "var(--shadow)",
            }}
          >
            <Icon
              name="bell"
              color="var(--brand)"
              size={20}
              style={{ flex: "none", marginTop: 2 }}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 800 }}>{ann.title}</div>
              {ann.body && (
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3, lineHeight: 1.5 }}>
                  {ann.body}
                </div>
              )}
            </div>
            <button
              onClick={() => {
                haptic("light");
                try {
                  localStorage.setItem(`mp_ann_${ann.id}`, "1");
                } catch {
                  /* xotira yo'q */
                }
                setAnns((prev) => prev.filter((x) => x.id !== ann.id));
              }}
              aria-label="dismiss"
              style={{
                flex: "none",
                border: "none",
                background: "transparent",
                color: "var(--faint)",
                fontSize: 16,
                cursor: "pointer",
                padding: 2,
              }}
            >
              ✕
            </button>
          </div>
        );
      })()}

      {/* ── [№17] Tayyorgarlik yo'li — real progressdan; kontent yo'q bo'lsa yashirin ── */}
      {path?.module && path.nodes.length > 0 && (
        <div
          style={{
            marginTop: 16,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 18,
            padding: "14px 15px",
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
            <Icon name="cap" color="var(--brand)" size={17} />
            <span style={{ flex: 1, fontSize: 13.5, fontWeight: 800 }}>
              {t(lang, "path_title")}
            </span>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: "var(--brand)" }}>
              {path.progress}%
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 12 }}>
            {path.module.name}
          </div>
          <div style={{ position: "relative" }}>
            {path.nodes.map((n, ix) => {
              const done = n.state === "done";
              const active = n.state === "active";
              const clickable = done || active;
              const color = done ? "var(--green)" : active ? "var(--brand)" : "var(--faint)";
              const icon =
                n.kind === "material"
                  ? "materials"
                  : n.kind === "lesson"
                    ? "book"
                    : n.kind === "test"
                      ? "tests"
                      : "sim";
              return (
                <div
                  key={n.kind + n.id}
                  style={{ display: "flex", gap: 11, alignItems: "stretch" }}
                >
                  {/* Vertikal chiziq + tugun */}
                  <div
                    style={{
                      flex: "none",
                      width: 30,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                    }}
                  >
                    <div
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 999,
                        background: done
                          ? "var(--green)"
                          : active
                            ? "var(--brand)"
                            : "var(--surface-2)",
                        border: active
                          ? "2px solid color-mix(in srgb, var(--brand) 40%, transparent)"
                          : "none",
                        display: "grid",
                        placeItems: "center",
                        boxShadow: active
                          ? "0 0 0 4px color-mix(in srgb, var(--brand) 14%, transparent)"
                          : "none",
                      }}
                    >
                      {n.state === "premium" ? (
                        <Icon name="lock" color="var(--muted)" size={14} />
                      ) : (
                        <Icon
                          name={done ? "check" : icon}
                          color={done || active ? "#fff" : "var(--faint)"}
                          size={14}
                        />
                      )}
                    </div>
                    {ix < path.nodes.length - 1 && (
                      <div
                        style={{
                          flex: 1,
                          width: 2,
                          minHeight: 16,
                          background: done ? "var(--green)" : "var(--border)",
                          opacity: 0.65,
                        }}
                      />
                    )}
                  </div>
                  {/* Matn */}
                  <button
                    onClick={() => {
                      if (!clickable) {
                        if (n.state === "premium") props.onGoPremium();
                        return;
                      }
                      haptic("light");
                      props.onPathNode(n.kind, n.id);
                    }}
                    disabled={!clickable && n.state !== "premium"}
                    style={{
                      flex: 1,
                      textAlign: "left",
                      border: "none",
                      background: "transparent",
                      padding: "3px 0 14px",
                      cursor: clickable || n.state === "premium" ? "pointer" : "default",
                      opacity: done ? 0.72 : n.state === "locked" ? 0.5 : 1,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 750,
                        color: "var(--text)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {n.title}
                    </div>
                    <div style={{ fontSize: 10.5, color, fontWeight: 700, marginTop: 2 }}>
                      {t(lang, `path_k_${n.kind}`)}
                      {n.state === "premium" ? ` · ${t(lang, "premium")}` : ""}
                      {done && n.meta ? ` · ${n.meta}%` : ""}
                      {active ? ` · ${t(lang, "path_now")}` : ""}
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── [№15] Kunlik vazifalar (3 quest, server-verified) + [№23] progressiv mukofot ── */}
      {quests && (
        <div
          style={{
            marginTop: 16,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: "13px 14px",
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 10 }}>
            <Icon name="target" color="var(--brand)" size={16} />
            <span style={{ flex: 1, fontSize: 13.5, fontWeight: 800 }}>{t(lang, "q_title")}</span>
            {quests.streak > 0 && (
              <span style={{ fontSize: 11, fontWeight: 800, color: "var(--gold)" }}>
                🔥 {quests.streak}
              </span>
            )}
          </div>
          {quests.quests.map((q) => (
            <div
              key={q.key}
              style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 8 }}
            >
              <span
                style={{
                  flex: "none",
                  width: 18,
                  height: 18,
                  borderRadius: 999,
                  background: q.done ? "var(--green)" : "var(--surface-2)",
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  fontSize: 10,
                  fontWeight: 900,
                }}
              >
                {q.done ? "✓" : ""}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 650,
                    color: q.done ? "var(--muted)" : "var(--text)",
                    textDecoration: q.done ? "line-through" : "none",
                  }}
                >
                  {t(lang, `q_${q.key}`)}
                </div>
                <div
                  style={{
                    height: 4,
                    borderRadius: 999,
                    background: "var(--surface-2)",
                    marginTop: 4,
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${Math.min(100, Math.round((q.progress / q.target) * 100))}%`,
                      background: q.done ? "var(--green)" : "var(--brand)",
                      borderRadius: 999,
                    }}
                  />
                </div>
              </div>
              <span style={{ flex: "none", fontSize: 11, fontWeight: 800, color: "var(--muted)" }}>
                {Math.min(q.progress, q.target)}/{q.target}
              </span>
            </div>
          ))}
          {quests.claimable && (
            <button
              onClick={async () => {
                if (claiming) return;
                setClaiming(true);
                try {
                  await claimQuests();
                  haptic("success");
                  setRefreshTick((k) => k + 1);
                } catch {
                  haptic("error");
                } finally {
                  setClaiming(false);
                }
              }}
              disabled={claiming}
              style={{
                width: "100%",
                marginTop: 6,
                border: "none",
                borderRadius: 11,
                background: "var(--green)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 13,
                padding: 10,
                cursor: "pointer",
                opacity: claiming ? 0.7 : 1,
              }}
            >
              ✓ {t(lang, "q_claim")}
            </button>
          )}
          {quests.claimed && (
            <div
              style={{
                marginTop: 6,
                fontSize: 11.5,
                color: "var(--muted)",
                textAlign: "center",
                fontWeight: 650,
              }}
            >
              {t(lang, "q_claimed")} · {t(lang, "q_reward_in", { n: String(quests.rewardIn) })}
            </div>
          )}
        </div>
      )}

      {/* ── [№23] Faollik kalendari (heatmap) + [№20] streak freeze ── */}
      {cal && cal.days.length > 0 && (
        <div
          style={{
            marginTop: 16,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: "13px 14px",
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 10 }}>
            <Icon name="flame" color="var(--gold)" size={16} />
            <span style={{ flex: 1, fontSize: 13.5, fontWeight: 800 }}>{t(lang, "cal_title")}</span>
            <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 700 }}>
              {t(lang, "cal_active", { n: String(cal.activeDays) })}
            </span>
          </div>
          <div
            className="noscroll"
            style={{
              display: "grid",
              gridTemplateRows: "repeat(7, 11px)",
              gridAutoFlow: "column",
              gap: 3,
              overflowX: "auto",
              paddingBottom: 2,
            }}
          >
            {cal.days.map((d) => {
              const lvl = d.count === 0 ? 0 : d.count === 1 ? 1 : d.count <= 3 ? 2 : 3;
              const bg = d.frozen
                ? "color-mix(in srgb, #38bdf8 55%, var(--surface-2))" // [№20] muzlatilgan kun OCHIQ ko'rinadi
                : lvl === 0
                  ? "var(--surface-2)"
                  : lvl === 1
                    ? "color-mix(in srgb, var(--green) 35%, var(--surface-2))"
                    : lvl === 2
                      ? "color-mix(in srgb, var(--green) 65%, var(--surface-2))"
                      : "var(--green)";
              return (
                <div
                  key={d.day}
                  title={`${d.day}${d.frozen ? " ❄" : ""} · ${d.count}`}
                  style={{ width: 11, height: 11, borderRadius: 3, background: bg }}
                />
              );
            })}
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              marginTop: 9,
              fontSize: 10.5,
              color: "var(--muted)",
            }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <i
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 2,
                  background: "color-mix(in srgb, #38bdf8 55%, var(--surface-2))",
                  display: "inline-block",
                }}
              />{" "}
              {t(lang, "cal_frozen")}
            </span>
            <span style={{ flex: 1 }} />
            {freeze && (freeze.weeklyLeft > 0 || freeze.bonus > 0) && (
              <button
                onClick={async () => {
                  if (freezing) return;
                  setFreezing(true);
                  try {
                    // eslint-disable-next-line react-hooks/rules-of-hooks -- useFreeze is an API call that is named like a hook; it runs in a click handler, not during render
                    await useFreeze();
                    haptic("success");
                    setRefreshTick((k) => k + 1);
                  } catch {
                    haptic("error");
                  } finally {
                    setFreezing(false);
                  }
                }}
                disabled={freezing}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 9,
                  background: "var(--surface-2)",
                  color: "var(--text)",
                  fontWeight: 800,
                  fontSize: 11,
                  padding: "6px 10px",
                  cursor: "pointer",
                }}
              >
                ❄ {t(lang, "frz_use")} ({freeze.weeklyLeft + freeze.bonus})
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── [TF-4] Mashq markazi: xatolar banki (T12) + takrorlash navbati (T11) ── */}
      {/* [PAST] due=0 bo'lsa ham blok ko'rinadi (keyingi muddat bo'lsa) — ilgari butunlay yashirilardi */}
      {prac && (prac.mistakes > 0 || prac.due > 0 || prac.leeches > 0 || prac.nextDueAt) && (
        <div
          style={{
            marginTop: 16,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: "13px 14px",
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 4 }}>
            <Icon name="tests" color="var(--brand)" size={16} />
            <span style={{ flex: 1, fontSize: 13.5, fontWeight: 800 }}>
              {t(lang, "prac_center")}
            </span>
          </div>
          {prac.due === 0 && prac.nextDueAt && (
            <div
              style={{ fontSize: 11.5, color: "var(--muted)", padding: "7px 0", lineHeight: 1.45 }}
            >
              🗓{" "}
              {t(lang, "rev_next", {
                d: new Date(prac.nextDueAt).toLocaleDateString(bcp47(lang), {
                  day: "numeric",
                  month: "short",
                }),
              })}
            </div>
          )}
          {prac.due > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "9px 0",
                borderBottom: prac.mistakes > 0 ? "1px solid var(--border-2)" : "none",
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>{t(lang, "rev_row")}</div>
                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 1 }}>
                  {t(lang, "rev_due", { n: String(prac.due) })}
                </div>
              </div>
              <button
                onClick={() => {
                  haptic("light");
                  props.onStartReview();
                }}
                style={{
                  flex: "none",
                  border: "none",
                  borderRadius: 10,
                  background: "var(--brand)",
                  color: "#fff",
                  fontWeight: 800,
                  fontSize: 12,
                  padding: "8px 14px",
                  cursor: "pointer",
                }}
              >
                {t(lang, "prac_start")}
              </button>
            </div>
          )}
          {prac.mistakes > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0" }}>
              <button
                onClick={() => {
                  haptic("light");
                  props.onOpenMistakes();
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  border: "none",
                  background: "transparent",
                  textAlign: "left",
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text)" }}>
                  {t(lang, "mist_row")} ›
                </div>
                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 1 }}>
                  {t(lang, "mist_count", { n: String(prac.mistakes) })}
                </div>
              </button>
              <button
                onClick={() => {
                  haptic("light");
                  props.onStartMistakes();
                }}
                style={{
                  flex: "none",
                  border: "1.5px solid var(--brand)",
                  borderRadius: 10,
                  background: "var(--surface)",
                  color: "var(--brand)",
                  fontWeight: 800,
                  fontSize: 12,
                  padding: "7px 14px",
                  cursor: "pointer",
                }}
              >
                {t(lang, "prac_start")}
              </button>
            </div>
          )}
          {prac.leeches > 0 && (
            <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4, lineHeight: 1.45 }}>
              📚 {t(lang, "rev_leech_hint", { n: String(prac.leeches) })}
            </div>
          )}
        </div>
      )}

      {weak?.ready === false && (stats?.testsCompleted ?? 0) > 0 && (
        <div
          style={{
            marginTop: 16,
            display: "flex",
            alignItems: "center",
            gap: 9,
            border: "1px dashed var(--border-2)",
            borderRadius: 13,
            padding: "10px 13px",
            color: "var(--muted)",
            fontSize: 12,
          }}
        >
          <Icon name="target" color="var(--faint)" size={15} />
          {t(lang, "wt_locked", { n: weak.minAnswers })}
        </div>
      )}

      {/* ── upcoming live (faqat REAL jonli test bo'lsa) ── */}
      {liveItem && (
        <button
          onClick={props.onGoLive}
          style={{
            marginTop: 16,
            width: "100%",
            textAlign: "left",
            background: "linear-gradient(120deg,#ef4444,#f97316)",
            border: "none",
            borderRadius: 16,
            padding: 14,
            display: "flex",
            alignItems: "center",
            gap: 12,
            cursor: "pointer",
            boxShadow: "0 8px 22px rgba(239,68,68,.3)",
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              flex: "none",
              borderRadius: 13,
              background: "rgba(255,255,255,.2)",
              display: "grid",
              placeItems: "center",
              animation: "mpPulse 2s infinite",
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="#fff">
              <path d="M13 2 4 14h7l-1 8 9-12h-7z" />
            </svg>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span
                style={{
                  fontSize: 9,
                  fontWeight: 800,
                  background: "#fff",
                  color: "#ef4444",
                  padding: "1px 6px",
                  borderRadius: 999,
                  letterSpacing: ".4px",
                }}
              >
                LIVE
              </span>
              <span
                style={{
                  fontSize: 14,
                  fontWeight: 750,
                  color: "#fff",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {liveItem.name}
              </span>
            </div>
            {/* ishtirokchilar soni server ro'yxatida yo'q — soxta son ko'rsatmaymiz */}
            {liveWhen && (
              <div style={{ fontSize: 11.5, color: "rgba(255,255,255,.9)", marginTop: 2 }}>
                {liveWhen}
              </div>
            )}
          </div>
          <span
            style={{
              flex: "none",
              background: "#fff",
              color: "#ef4444",
              fontWeight: 800,
              fontSize: 12.5,
              padding: "8px 13px",
              borderRadius: 11,
            }}
          >
            {t(lang, "h_join")}
          </span>
        </button>
      )}

      {/* ── №13: o'tgan live'dagi REAL o'rin (faqat qatnashgan bo'lsa) ── */}
      {pastLive && (
        <button
          onClick={() => {
            haptic("light");
            props.onGoLive();
          }}
          style={{
            marginTop: 16,
            width: "100%",
            textAlign: "left",
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: 14,
            display: "flex",
            alignItems: "center",
            gap: 12,
            cursor: "pointer",
            boxShadow: "var(--shadow)",
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              flex: "none",
              borderRadius: 13,
              background: "color-mix(in srgb, var(--gold) 16%, transparent)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <Icon name="trophy" color="var(--gold)" size={22} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 11,
                fontWeight: 750,
                color: "var(--muted)",
                textTransform: "uppercase",
                letterSpacing: 0.3,
              }}
            >
              {t(lang, "h_past_live")}
            </div>
            <div
              style={{
                fontSize: 13.5,
                fontWeight: 750,
                color: "var(--text)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                marginTop: 2,
              }}
            >
              {pastLive.name}
            </div>
          </div>
          <span style={{ flex: "none", fontSize: 15, fontWeight: 850, color: "var(--gold)" }}>
            {t(lang, "h_live_rank", { rank: pastLive.rank })}
          </span>
        </button>
      )}

      {/* ── weekly rank ── */}
      <div
        style={{
          marginTop: 16,
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          marginBottom: 9,
          padding: "0 2px",
        }}
      >
        <div
          style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 15, fontWeight: 750 }}
        >
          <svg
            viewBox="0 0 24 24"
            width="17"
            height="17"
            fill="none"
            stroke="var(--gold)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" />
            <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
          </svg>
          {t(lang, "h_weekly")}
        </div>
        <button
          onClick={props.onGoReyting}
          style={{
            border: "none",
            background: "none",
            color: "var(--brand)",
            fontSize: 12.5,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {t(lang, "h_seeall")}
        </button>
      </div>
      {loading ? (
        <Shimmer height={120} radius={16} />
      ) : (
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: 6,
            boxShadow: "var(--shadow)",
          }}
        >
          {topRows.length === 0 && (
            <div
              style={{
                textAlign: "center",
                padding: "18px 12px",
                color: "var(--faint)",
                fontSize: 12.5,
              }}
            >
              {t(lang, "h_weekly_empty")}
              <button
                onClick={() => {
                  haptic("light");
                  props.onGoTests();
                }}
                style={{
                  display: "block",
                  margin: "10px auto 2px",
                  border: "none",
                  background: "var(--brand)",
                  color: "#fff",
                  borderRadius: 999,
                  padding: "7px 16px",
                  fontSize: 12,
                  fontWeight: 750,
                  cursor: "pointer",
                }}
              >
                {t(lang, "h_cta_first_test")}
              </button>
            </div>
          )}
          {topRows.map((r) => (
            <div
              key={r.rank}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                padding: "8px 8px",
                borderRadius: 11,
                background: r.rank === 1 ? "rgba(245,158,11,.1)" : "transparent",
              }}
            >
              <span style={{ width: 26, flex: "none", textAlign: "center", fontSize: 15 }}>
                {MEDALS[r.rank - 1] ?? r.rank}
              </span>
              <UserAvatar
                userId={r.userId}
                size={30}
                fallback={r.ini}
                style={{ background: r.av, fontSize: 12 }}
              />
              <span
                style={{
                  flex: 1,
                  fontSize: 13,
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {r.name}
              </span>
              <span style={{ flex: "none", fontSize: 13, fontWeight: 800, color: "var(--gold)" }}>
                {fmt(r.score)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* ── №10: bosh ekranga yorliq taklifi (faqat qo'llab-quvvatlansa va qo'shilmagan bo'lsa) ── */}
      {showA2hs && (
        <div
          style={{
            marginTop: 14,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: "12px 14px",
            display: "flex",
            alignItems: "center",
            gap: 11,
            boxShadow: "var(--shadow)",
          }}
        >
          <div
            style={{
              width: 38,
              height: 38,
              flex: "none",
              borderRadius: 12,
              background: "color-mix(in srgb, var(--brand) 12%, transparent)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <Icon name="home" color="var(--brand)" size={20} />
          </div>
          <div style={{ flex: 1, fontSize: 12.5, fontWeight: 650, lineHeight: 1.4 }}>
            {t(lang, "a2hs_title")}
          </div>
          <button
            onClick={() => {
              haptic("light");
              dismissA2hs(true);
            }}
            style={{
              flex: "none",
              border: "none",
              background: "var(--brand)",
              color: "#fff",
              borderRadius: 999,
              padding: "7px 14px",
              fontSize: 12.5,
              fontWeight: 750,
              cursor: "pointer",
            }}
          >
            {t(lang, "a2hs_add")}
          </button>
          <button
            onClick={() => dismissA2hs(false)}
            aria-label="Yopish"
            style={{
              flex: "none",
              border: "none",
              background: "none",
              color: "var(--faint)",
              fontSize: 16,
              cursor: "pointer",
              padding: 4,
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* ── №6: referral kartasi — faqat REAL claim qilingan taklif soni, soxta ijtimoiy isbot yo'q ── */}
      {refLink && (
        <div
          style={{
            marginTop: 14,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: "12px 14px",
            display: "flex",
            alignItems: "center",
            gap: 11,
            boxShadow: "var(--shadow)",
          }}
        >
          <div
            style={{
              width: 42,
              height: 42,
              flex: "none",
              borderRadius: 13,
              background: "color-mix(in srgb, var(--brand) 12%, transparent)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <Icon name="users" color="var(--brand)" size={21} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800 }}>{t(lang, "h_ref_title")}</div>
            <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
              {(refCount ?? 0) > 0
                ? `${refCount} ${t(lang, "referral_invited")}`
                : t(lang, "referral_reward_hint")}
            </div>
          </div>
          <button
            onClick={() => {
              haptic("light");
              shareViaTelegram(refLink, t(lang, "ref_invite_msg"));
            }}
            style={{
              flex: "none",
              border: "none",
              background: "var(--brand)",
              color: "#fff",
              borderRadius: 999,
              padding: "8px 15px",
              fontSize: 12.5,
              fontWeight: 750,
              cursor: "pointer",
            }}
          >
            {t(lang, "h_invite_cta")}
          </button>
        </div>
      )}

      {/* ── premium banner ── */}
      {!user?.isPremium && (
        <button
          onClick={props.onGoPremium}
          style={{
            marginTop: 14,
            width: "100%",
            textAlign: "left",
            background: "linear-gradient(120deg,#f59e0b,#f97316)",
            border: "none",
            borderRadius: 16,
            padding: 15,
            display: "flex",
            alignItems: "center",
            gap: 12,
            cursor: "pointer",
            boxShadow: "0 8px 22px rgba(245,158,11,.32)",
            overflow: "hidden",
            position: "relative",
          }}
        >
          <div style={{ position: "absolute", right: -6, top: -8, opacity: 0.2 }}>
            <svg
              viewBox="0 0 24 24"
              width="72"
              height="72"
              fill="none"
              stroke="#fff"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 18h16M4 18l-1.4-9 5.4 4L12 5l4 8 5.4-4L20 18" />
            </svg>
          </div>
          <div
            style={{
              width: 46,
              height: 46,
              flex: "none",
              borderRadius: 14,
              background: "rgba(255,255,255,.22)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <svg
              viewBox="0 0 24 24"
              width="24"
              height="24"
              fill="none"
              stroke="#fff"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 3h12l3 6-9 12L3 9z" />
              <path d="M3 9h18M8.5 3 6 9l6 12 6-12-2.5-6" />
            </svg>
          </div>
          <div style={{ flex: 1, position: "relative" }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: "#fff" }}>{t(lang, "h_gopro")}</div>
            <div style={{ fontSize: 11.5, color: "rgba(255,255,255,.92)", marginTop: 2 }}>
              {t(lang, "h_pro_benefit")}
            </div>
          </div>
          <svg
            style={{ flex: "none", position: "relative" }}
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#fff"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>
      )}
    </div>
  );
}
