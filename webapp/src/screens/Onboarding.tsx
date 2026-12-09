import { useEffect, useRef, useState } from "react";
import { MathText } from "../MathText";
import type { UserDto } from "@malakapro/shared";
import { t, LANGS, LANG_META, type Lang } from "../i18n";
import { haptic, getSafeAreaInsets, getTelegram } from "../telegram";
import { startAttempt, submitAnswer, finishAttempt, getUserCount } from "../api";
import type { TestListItem, Question } from "../types";

/**
 * Onboarding — .dc.html `isOnboarding`/`vals_onboarding` 1:1 (auth→lang→welcome×4).
 * Real ilova Telegram initData bilan avtomat autentifikatsiya qiladi, shuning uchun
 * bu ekran faqat BIRINCHI ochilishda ko'rsatiladi (App.tsx `mp_onboarded` localStorage
 * bayrog'i bilan gated); "continue" tugmasi haqiqiy auth'ни bloklamaydi.
 *
 * MUHIM: App.tsx bu ekranni FAQAT `phase==="ready"` bo'lgach render qiladi — ya'ni
 * login()+getProfile() bu ekran ko'rinishidan OLDIN allaqachon muvaffaqiyatli tugagan.
 * Shu sabab "Davom etish" tugmasi ORQASIDA HECH QANDAY haqiqiy kutish yo'q — faqat
 * qisqa tasdiq-animatsiya (soxta "yuklanmoqda" spinner emas, honest micro-transition).
 */

// accent — dekorativ elementlar (ikonka/nuqta) uchun CSS token; ctaBg — tugma foni,
// oq matn bilan WCAG AA (≥4.5:1) kontrastini ta'minlaydigan qorong'ilashtirilgan variant.
const SLIDES = [
  { accent: "var(--brand)", ctaBg: "var(--brand-cta)", tKey: "ob_w1t", dKey: "ob_w1d" },
  { accent: "var(--live)", ctaBg: "var(--live-cta)", tKey: "ob_w2t", dKey: "ob_w2d" },
  { accent: "var(--cert)", ctaBg: "var(--cert-cta)", tKey: "ob_w3t", dKey: "ob_w3d" },
  { accent: "var(--material)", ctaBg: "var(--material-cta)", tKey: "ob_w4t", dKey: "ob_w4d" },
] as const;

const TOTAL_STEPS = 2 + SLIDES.length; // auth + lang + har bir welcome slayd — yagona progress hisobi
const SWIPE_THRESHOLD = 60;
const SKIP_DELAY_MS = 1200;

function initialsOf(name?: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "🙂";
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}

function firstNameOf(name?: string): string | null {
  const first = (name ?? "").trim().split(/\s+/).filter(Boolean)[0];
  return first || null;
}

function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}

/** Slayd/chip/hero-badge ikonkalari — bitta joyda (test/live+duel/sertifikat/kurs+material). */
function heroIcon(kind: 0 | 1 | 2 | 3, color: string, size: number) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: color,
    strokeWidth: "1.7",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  if (kind === 0)
    return (
      <svg {...common}>
        <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
        <rect x="9" y="3" width="6" height="4" rx="1" />
        <path d="m9 14 2 2 4-4" />
      </svg>
    );
  if (kind === 1)
    return (
      <svg {...common}>
        <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z" />
      </svg>
    );
  if (kind === 2)
    return (
      <svg {...common}>
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M4 22h16" />
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2Z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7Z" />
    </svg>
  );
}

/** Yagona progress-nuqtalar — auth/lang/welcome barchasida bir xil umumiy hisobda (5 qadam). */
function ProgressDots({
  index,
  active,
  inactive,
}: {
  index: number;
  active: string;
  inactive: string;
}) {
  return (
    <div style={{ display: "flex", gap: 6, justifyContent: "center", alignItems: "center" }}>
      {Array.from({ length: TOTAL_STEPS }, (_, n) => (
        <span
          key={n}
          style={{
            width: n === index ? 20 : 6,
            height: 6,
            borderRadius: 999,
            background: n === index ? active : inactive,
            transition: "all .3s ease",
          }}
        />
      ))}
    </div>
  );
}

const fullScreen: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 50,
  display: "flex",
  flexDirection: "column",
  background: "var(--surface-3)",
  color: "var(--text)",
  overflowY: "auto",
};

export default function Onboarding({
  lang,
  user,
  tests,
  onChangeLang,
  onDone,
}: {
  lang: Lang;
  user: UserDto | null;
  tests: TestListItem[];
  onChangeLang: (l: Lang) => void;
  onDone: () => void;
}) {
  const [step, setStep] = useState<"auth" | "lang" | "welcome">("auth");
  const [slide, setSlide] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [insets] = useState(() => getSafeAreaInsets());
  const [reduceMotion] = useState(prefersReducedMotion);
  const firstName = firstNameOf(user?.fullName);

  // Telegram akkaunt-tasdiqlash kartochkasi uchun HAQIQIY avatar (rasm bo'lsa
  // rasm, bo'lmasa Telegram'ning o'z rangli-bosh-harflar avatari) — bu yerda
  // to'g'ri, chunki kartaning maqsadi aynan "Telegram tasdiqlagan shaxs" ekanini
  // ko'rsatish. Yuklanmasa (onError) — halol fallback: initialsOf().
  const [accountPhotoBroken, setAccountPhotoBroken] = useState(false);
  const accountPhotoUrl = getTelegram()?.initDataUnsafe?.user?.photo_url;
  const showAccountPhoto = Boolean(accountPhotoUrl) && !accountPhotoBroken;

  // Auth-hero badge: 3 ta ikonka aylanadi (test/Live+Duel/sertifikat, dekorativ).
  // ESLATMA: Telegram `photo_url` haqiqiy yuklangan surat bo'lmasa ham BO'SH
  // QOLMAYDI — o'zining rangli-bosh-harflar avatarini URL sifatida qaytaradi
  // (yuqoridagi hisob-kartochkasidagi bilan bir xil natija) — shu sabab bu
  // maydonni "haqiqiy surat bormi" belgisi sifatida hero-badge uchun ishlatib
  // bo'lmaydi (u yerda faqat dekorativ ikonka-sikl ishlatiladi).
  const [heroIconIdx, setHeroIconIdx] = useState(0);
  useEffect(() => {
    if (reduceMotion) return;
    const iv = setInterval(() => setHeroIconIdx((i) => ((i + 1) % 3) as 0 | 1 | 2), 2200);
    return () => clearInterval(iv);
  }, [reduceMotion]);

  // Real ro'yxatdan o'tgan foydalanuvchilar soni — ijtimoiy dalil (soxta emas, kichik bo'lsa ham halol).
  const [userCount, setUserCount] = useState<number | null>(null);
  useEffect(() => {
    getUserCount()
      .then((r) => setUserCount(r.count))
      .catch(() => setUserCount(null));
  }, []);

  // Real namunaviy savol (Faza: "birinchi slaydni interaktiv qilish") — soxta ballsiz,
  // mavjud xavfsiz startAttempt/submitAnswer orqali (is_correct submitdan oldin oshkor emas).
  // Tasodifiy test — bir marta, komponent umri davomida barqaror (har renderда o'zgarmaydi),
  // shu bilan har foydalanuvchi/sessiya bir xil tor mavzuga qaramaydi.
  const [sampleTest] = useState<TestListItem | null>(() => {
    const eligible = tests.filter(
      (tst) => (tst.tier === "free" || tst.isDemo) && tst.questionCount > 0,
    );
    return eligible.length > 0 ? eligible[Math.floor(Math.random() * eligible.length)] : null;
  });
  const [sampleQ, setSampleQ] = useState<Question | null>(null);
  const [sampleAttemptId, setSampleAttemptId] = useState<string | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [sampleFailed, setSampleFailed] = useState(false);
  const [samplePicked, setSamplePicked] = useState<string | null>(null);
  const [sampleCorrect, setSampleCorrect] = useState<boolean | null>(null);

  useEffect(() => {
    if (
      step !== "welcome" ||
      slide !== 0 ||
      !sampleTest ||
      sampleQ ||
      sampleLoading ||
      sampleFailed
    )
      return;
    let cancelled = false;
    setSampleLoading(true);
    // [O1] Namuna MASHQ rejimida ochiladi: (a) urinish statistikaga/reytingga kirmaydi,
    // (b) CBT (attestatsiya) testda ham javob to'g'riligi ochiladi — aks holda
    // namunaviy savol feedbacksiz qolardi, (c) taymer bosimi yo'q.
    startAttempt(sampleTest.id, lang, "practice")
      .then((start) => {
        if (cancelled) return;
        const q = start.questions[Math.floor(Math.random() * start.questions.length)];
        if (q) {
          setSampleAttemptId(start.attemptId);
          setSampleQ(q);
        } else {
          setSampleFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setSampleFailed(true);
      })
      .finally(() => {
        if (!cancelled) setSampleLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [step, slide]);

  function pickSample(optId: string) {
    if (!sampleAttemptId || !sampleQ || samplePicked) return;
    setSamplePicked(optId);
    submitAnswer(sampleAttemptId, sampleQ.id, optId, lang)
      .then((res) => {
        setSampleCorrect(res.isCorrect ?? null);
        // [O1] isCorrect null bo'lsa (kutilmagan holat) noto'g'ri "xato" titrashi bo'lmasin
        if (res.isCorrect === true) haptic("success");
        else if (res.isCorrect === false) haptic("error");
        // [O1] Namuna urinishini DARHOL yakunlaymiz — aks holda u in_progress qolib,
        // keyin Home'da "Yakunlanmagan test bor" modalini chiqarardi.
        void finishAttempt(sampleAttemptId).catch(() => undefined);
      })
      .catch(() => setSampleCorrect(null));
  }

  // Skip — 1-slaydda darhol bosilmasin (mahsulotning qolgan qismi ko'rinmay qolmasligi uchun).
  const [skipReady, setSkipReady] = useState(slide !== 0);
  useEffect(() => {
    if (slide !== 0) {
      setSkipReady(true);
      return;
    }
    setSkipReady(false);
    const to = setTimeout(() => setSkipReady(true), SKIP_DELAY_MS);
    return () => clearTimeout(to);
  }, [slide]);

  // Bug tuzatish: `confirming` auth→lang o'tishida true bo'lib qoladi va hech
  // qachon reset bo'lmasdi — orqaga (lang→auth) qaytgach "Davom etish" tugmasi
  // butunlay bosilmay qolardi. Auth bosqichiga har qaytganda reset qilamiz.
  useEffect(() => {
    if (step === "auth") setConfirming(false);
  }, [step]);

  // Auth HAQIQATDA allaqachon tugagan (yuqoridagi izohga qarang) — shu sabab bu yerda
  // kutish YO'Q, faqat qisqa tasdiq-animatsiya + haptik, keyin darhol keyingi bosqich.
  function doAuth() {
    if (confirming) return;
    setConfirming(true);
    haptic("light");
    setTimeout(() => setStep("lang"), 240);
  }
  function topBack() {
    if (step === "welcome") {
      if (slide > 0) setSlide(slide - 1);
      else setStep("lang");
    } else if (step === "lang") {
      setStep("auth");
    }
  }
  function slideNext() {
    const isLast = slide >= SLIDES.length - 1;
    haptic(isLast ? "success" : "light");
    if (!isLast) setSlide(slide + 1);
    else onDone();
  }

  // [FIX-5-uslub] Native BackButton — Onboarding o'zi mustaqil boshqaradi (App.tsx
  // o'zining BackButton effektini onboarding tugaguncha butunlay to'xtatib turadi).
  useEffect(() => {
    const bb = getTelegram()?.BackButton;
    if (!bb) return;
    if (step === "auth") {
      bb.hide();
      return;
    }
    const handler = () => topBack();
    bb.onClick(handler);
    bb.show();
    return () => {
      bb.offClick(handler);
      bb.hide();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [step, slide]);

  // Swipe-gesture — welcome karoseli uchun (tugma hamon ishlaydi, bu qo'shimcha kirish).
  const dragStartX = useRef<number | null>(null);
  const dragStartY = useRef<number | null>(null);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  function onTouchStart(e: React.TouchEvent) {
    dragStartX.current = e.touches[0].clientX;
    dragStartY.current = e.touches[0].clientY;
    setDragging(true);
  }
  function onTouchMove(e: React.TouchEvent) {
    if (dragStartX.current === null) return;
    const dx = e.touches[0].clientX - dragStartX.current;
    const dy = dragStartY.current !== null ? e.touches[0].clientY - dragStartY.current : 0;
    if (Math.abs(dx) > Math.abs(dy)) setDragX(dx);
  }
  function onTouchEnd() {
    const dx = dragX;
    setDragging(false);
    setDragX(0);
    dragStartX.current = null;
    dragStartY.current = null;
    if (dx <= -SWIPE_THRESHOLD) slideNext();
    else if (dx >= SWIPE_THRESHOLD) topBack();
  }

  // ── AUTH ──
  if (step === "auth") {
    return (
      <div style={fullScreen}>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            background:
              "linear-gradient(165deg, var(--onb-hero-1) 0%, var(--onb-hero-2) 55%, var(--onb-hero-3) 100%)",
            position: "relative",
            overflow: "hidden",
            animation: reduceMotion ? undefined : "mpRise .4s ease both",
          }}
        >
          <Circle top={-70} right={-50} size={220} a={0.12} />
          <Circle top={110} left={-80} size={190} a={0.06} />
          <Circle bottom={200} right={-30} size={130} a={0.05} />
          <div style={{ position: "absolute", top: 14 + insets.top, left: 0, right: 0, zIndex: 2 }}>
            <ProgressDots index={0} active="#fff" inactive="rgba(255,255,255,.35)" />
          </div>
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              padding: `${48 + insets.top}px 30px 24px`,
              position: "relative",
              zIndex: 1,
            }}
          >
            <div
              style={{
                width: 94,
                height: 94,
                borderRadius: 27,
                background: "#fff",
                display: "grid",
                placeItems: "center",
                boxShadow: "0 18px 44px rgba(0,0,0,.3)",
                overflow: "hidden",
                animation: reduceMotion ? undefined : "mpPop .55s ease both",
              }}
            >
              <div
                key={heroIconIdx}
                style={{ animation: reduceMotion ? undefined : "mpPop .4s ease both" }}
              >
                {heroIcon(
                  heroIconIdx as 0 | 1 | 2,
                  ["var(--brand)", "var(--live)", "var(--cert)"][heroIconIdx],
                  52,
                )}
              </div>
            </div>
            <div
              style={{
                fontSize: 31,
                fontWeight: 850,
                color: "#fff",
                marginTop: 24,
                letterSpacing: "-.6px",
                animation: reduceMotion ? undefined : "mpRise .4s ease .12s both",
              }}
            >
              Oliy Matematika TV
            </div>
            <div
              style={{
                fontSize: "clamp(13px, 3.6vw, 15px)",
                color: "rgba(255,255,255,.92)",
                marginTop: 9,
                lineHeight: 1.55,
                maxWidth: 290,
                animation: reduceMotion ? undefined : "mpRise .4s ease .2s both",
              }}
            >
              {t(lang, "ob_tagline")}
            </div>
            <div
              style={{
                display: "flex",
                gap: 8,
                marginTop: 24,
                flexWrap: "wrap",
                justifyContent: "center",
                animation: reduceMotion ? undefined : "mpRise .4s ease .28s both",
              }}
            >
              {(
                [
                  tests.length > 0
                    ? {
                        icon: 0 as const,
                        text: t(lang, "ob_chip_tests").replace("{n}", String(tests.length)),
                      }
                    : null,
                  { icon: 1 as const, text: t(lang, "nav_live") },
                  { icon: 3 as const, text: t(lang, "ob_chip_courses") },
                  { icon: 2 as const, text: t(lang, "ob_chip_cert") },
                ] as const
              )
                .filter((c): c is { icon: 0 | 1 | 2 | 3; text: string } => Boolean(c))
                .map((c) => (
                  <span
                    key={c.text}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      fontSize: 11.5,
                      fontWeight: 700,
                      color: "#fff",
                      background: "rgba(255,255,255,.14)",
                      backdropFilter: "blur(8px)",
                      WebkitBackdropFilter: "blur(8px)",
                      border: "1px solid rgba(255,255,255,.28)",
                      padding: "6px 14px",
                      borderRadius: 999,
                    }}
                  >
                    {heroIcon(c.icon, "rgba(255,255,255,.85)", 13)}
                    {c.text}
                  </span>
                ))}
            </div>
          </div>
          <div
            style={{
              background: "var(--surface)",
              borderRadius: "28px 28px 0 0",
              padding: `22px 22px calc(20px + env(safe-area-inset-bottom) + ${insets.bottom}px)`,
              boxShadow: "0 -2px 8px rgba(0,0,0,.10), 0 -18px 40px rgba(0,0,0,.16)",
              position: "relative",
              zIndex: 1,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 13,
                background: "var(--surface-2)",
                borderRadius: 16,
                padding: "12px 13px",
              }}
            >
              <div
                style={{
                  width: 46,
                  height: 46,
                  flex: "none",
                  borderRadius: "50%",
                  background: "linear-gradient(135deg, var(--onb-hero-1), var(--onb-hero-2))",
                  display: "grid",
                  placeItems: "center",
                  color: "#fff",
                  fontWeight: 800,
                  fontSize: 16,
                  overflow: "hidden",
                }}
              >
                {showAccountPhoto ? (
                  <img
                    src={accountPhotoUrl}
                    alt=""
                    onError={() => setAccountPhotoBroken(true)}
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                ) : (
                  initialsOf(user?.fullName)
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 750,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {user?.fullName ?? "Telegram"}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--muted)",
                    display: "flex",
                    alignItems: "center",
                    gap: 5,
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="#2AABEE">
                    <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.64 6.8-1.56 7.36c-.12.53-.43.66-.86.41l-2.35-1.73-1.13 1.09c-.13.13-.24.24-.49.24l.18-2.48 4.46-4.03c.19-.17-.04-.27-.3-.1l-5.5 3.47-2.37-.74c-.52-.16-.53-.52.11-.77l9.24-3.56c.43-.16.8.1.66.76Z" />
                  </svg>
                  {t(lang, "ob_signed_as")}
                </div>
              </div>
              <svg
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--green)"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </div>
            <button
              onClick={doAuth}
              style={{
                width: "100%",
                marginTop: 15,
                border: "none",
                borderRadius: 15,
                background: "var(--brand-cta)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 16,
                padding: 16,
                cursor: "pointer",
                boxShadow: "0 10px 24px rgba(42,171,238,.4)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 9,
                transform: confirming ? "scale(.98)" : "scale(1)",
                opacity: confirming ? 0.85 : 1,
                transition: "transform .15s ease, opacity .15s ease",
              }}
            >
              {t(lang, "ob_continue")}
            </button>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                justifyContent: "center",
                marginTop: 13,
              }}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--faint)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="11" width="18" height="10" rx="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span style={{ fontSize: 11.5, color: "var(--muted)" }}>{t(lang, "ob_secure")}</span>
            </div>
            {userCount != null && userCount > 0 && (
              <div
                style={{
                  textAlign: "center",
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: "var(--brand)",
                  marginTop: 10,
                }}
              >
                {t(lang, "ob_social_proof").replace("{n}", String(userCount))}
              </div>
            )}
            <div
              style={{
                fontSize: 10.5,
                color: "var(--faint)",
                textAlign: "center",
                marginTop: 11,
                lineHeight: 1.5,
              }}
            >
              {t(lang, "ob_terms")}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── LANGUAGE ──
  if (step === "lang") {
    return (
      <div style={fullScreen}>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            padding: `${14 + insets.top}px 22px calc(20px + env(safe-area-inset-bottom) + ${insets.bottom}px)`,
            animation: reduceMotion ? undefined : "mpRise .35s ease both",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: 10,
            }}
          >
            <BackBtn
              onClick={() => {
                haptic("light");
                topBack();
              }}
            />
            <ProgressDots index={1} active="var(--brand)" inactive="var(--surface-2)" />
            <div style={{ width: 38 }} />
          </div>
          <div style={{ marginTop: 28 }}>
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 15,
                background: "var(--surface-2)",
                display: "grid",
                placeItems: "center",
                marginBottom: 16,
              }}
            >
              <svg
                width="27"
                height="27"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--brand)"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M2 12h20" />
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z" />
              </svg>
            </div>
            <div
              style={{
                fontSize: "clamp(22px, 6vw, 27px)",
                fontWeight: 850,
                letterSpacing: "-.4px",
              }}
            >
              {t(lang, "ob_lang_title")}
            </div>
            <div style={{ fontSize: 13.5, color: "var(--muted)", marginTop: 7, lineHeight: 1.5 }}>
              {t(lang, "ob_lang_sub")}
            </div>
          </div>
          <div
            role="radiogroup"
            aria-label={t(lang, "ob_lang_title")}
            style={{ display: "flex", flexDirection: "column", gap: 11, marginTop: 26 }}
          >
            {LANGS.map((code) => {
              const l = LANG_META[code];
              const sel = lang === code;
              return (
                <button
                  key={code}
                  role="radio"
                  aria-checked={sel}
                  onClick={() => {
                    haptic("selection");
                    onChangeLang(code);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 13,
                    width: "100%",
                    textAlign: "left",
                    border: `2px solid ${sel ? "var(--brand)" : "color-mix(in srgb, var(--text) 35%, var(--border))"}`,
                    background: sel
                      ? "color-mix(in srgb, var(--brand) 9%, transparent)"
                      : "color-mix(in srgb, var(--text) 3%, var(--surface))",
                    color: "var(--text)",
                    borderRadius: 16,
                    padding: 14,
                    cursor: "pointer",
                    transition: "all .18s ease",
                    boxShadow: "var(--shadow)",
                    fontFamily: "inherit",
                  }}
                >
                  <span style={{ fontSize: 29, lineHeight: 1 }}>{l.flag}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15.5, fontWeight: 750, color: "var(--text)" }}>
                      {l.native}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>{l.enName}</div>
                  </div>
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      flex: "none",
                      borderRadius: "50%",
                      border: `2px solid ${sel ? "var(--brand)" : "color-mix(in srgb, var(--text) 35%, var(--border-2))"}`,
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    {sel && (
                      <span
                        style={{
                          width: 12,
                          height: 12,
                          borderRadius: "50%",
                          background: "var(--brand)",
                        }}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <div style={{ flex: 1, minHeight: 20 }} />
          <button
            onClick={() => {
              haptic("light");
              setSlide(0);
              setStep("welcome");
            }}
            style={{
              width: "100%",
              border: "none",
              borderRadius: 15,
              background: "var(--brand-cta)",
              color: "#fff",
              fontWeight: 800,
              fontSize: 16,
              padding: 16,
              cursor: "pointer",
              boxShadow: "0 10px 24px rgba(42,171,238,.36)",
            }}
          >
            {t(lang, "ob_continue")} →
          </button>
        </div>
      </div>
    );
  }

  // ── WELCOME CAROUSEL ──
  const cur = SLIDES[slide] ?? SLIDES[0];

  const showSample = slide === 0 && (sampleQ || sampleLoading);
  const dragT = dragging ? "none" : "transform .25s ease";

  return (
    <div style={fullScreen}>
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          padding: `${14 + insets.top}px 22px calc(20px + env(safe-area-inset-bottom) + ${insets.bottom}px)`,
          position: "relative",
          overflow: "hidden",
        }}
      >
        {/* Fon-doira parallax (drag'дан sekinroq harakatlanadi) */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            transform: `translateX(${dragX * 0.3}px)`,
            transition: dragT,
            pointerEvents: "none",
          }}
        >
          <Circle top={40} right={-60} size={170} a={0.05} tint={cur.accent} />
          <Circle bottom={120} left={-70} size={150} a={0.04} tint={cur.accent} />
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: 10,
            position: "relative",
          }}
        >
          <BackBtn
            onClick={() => {
              haptic("light");
              topBack();
            }}
          />
          <button
            onClick={() => {
              haptic("light");
              onDone();
            }}
            disabled={!skipReady}
            style={{
              border: "none",
              background: "none",
              color: "var(--muted)",
              fontSize: 13.5,
              fontWeight: 700,
              cursor: skipReady ? "pointer" : "default",
              padding: "8px 6px",
              opacity: skipReady ? 1 : 0,
              pointerEvents: skipReady ? "auto" : "none",
              transition: "opacity .3s ease",
            }}
          >
            {t(lang, "ob_skip")}
          </button>
        </div>

        <div
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: showSample ? "stretch" : "center",
            justifyContent: showSample ? "flex-start" : "center",
            textAlign: showSample ? "left" : "center",
            padding: showSample ? "6px 2px" : "10px 6px",
            position: "relative",
            transform: `translateX(${dragX}px)`,
            transition: dragT,
          }}
        >
          {showSample ? (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  marginBottom: 16,
                  animation: reduceMotion ? undefined : "mpRise .4s ease both",
                }}
              >
                <div
                  style={{
                    width: 60,
                    height: 60,
                    borderRadius: 18,
                    background: `color-mix(in srgb, ${cur.accent} 14%, transparent)`,
                    display: "grid",
                    placeItems: "center",
                    flex: "none",
                  }}
                >
                  {heroIcon(0, cur.accent, 30)}
                </div>
                <div style={{ minWidth: 0 }}>
                  {firstName && (
                    <div style={{ fontSize: 13, fontWeight: 750, color: cur.accent }}>
                      {t(lang, "ob_hello").replace("{name}", firstName)}
                    </div>
                  )}
                  <div style={{ fontSize: 19, fontWeight: 850 }}>{t(lang, cur.tKey)}</div>
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 10,
                  animation: reduceMotion ? undefined : "mpRise .4s ease .08s both",
                }}
              >
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "5px 11px 5px 8px",
                    borderRadius: 999,
                    background: `color-mix(in srgb, ${cur.accent} 16%, transparent)`,
                    border: `1px solid color-mix(in srgb, ${cur.accent} 32%, transparent)`,
                  }}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill={cur.accent}>
                    <path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8L12 2Z" />
                  </svg>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 800,
                      color: cur.accent,
                      textTransform: "uppercase",
                      letterSpacing: 0.3,
                    }}
                  >
                    {t(lang, "ob_try_sample")}
                  </span>
                </div>
                <span style={{ fontSize: 11, color: "var(--faint)" }}>
                  {t(lang, "ob_sample_no_stakes")}
                </span>
              </div>
              {sampleLoading && !sampleQ && (
                <div
                  style={{
                    height: 168,
                    borderRadius: 16,
                    background:
                      "linear-gradient(90deg, var(--surface-2) 25%, var(--surface) 37%, var(--surface-2) 63%)",
                    backgroundSize: "400% 100%",
                    animation: reduceMotion ? undefined : "mpShimmer 1.4s ease infinite",
                  }}
                />
              )}
              {sampleQ && (
                <div
                  style={{
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: 16,
                    padding: 16,
                    boxShadow: "var(--shadow)",
                    animation: reduceMotion ? undefined : "mpRise .4s ease .14s both",
                  }}
                >
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 700,
                      marginBottom: 12,
                      lineHeight: 1.42,
                      color: "var(--text)",
                    }}
                  >
                    <MathText text={sampleQ.content} />
                  </div>
                  {sampleQ.options.map((o) => {
                    const picked = samplePicked === o.id;
                    let bg = "var(--surface-2)";
                    let bd = "var(--border)";
                    let cl = "var(--text)";
                    if (samplePicked) {
                      if (picked && sampleCorrect === true) {
                        bg = "var(--correct-bg)";
                        bd = "var(--green)";
                        cl = "var(--green-d)";
                      } else if (picked && sampleCorrect === false) {
                        bg = "var(--wrong-bg)";
                        bd = "var(--live)";
                        cl = "var(--live)";
                      } else {
                        bg = "var(--surface-2)";
                      }
                    }
                    return (
                      <button
                        key={o.id}
                        disabled={!!samplePicked}
                        onClick={() => pickSample(o.id)}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          textAlign: "left",
                          background: bg,
                          border: `1.5px solid ${bd}`,
                          color: cl,
                          fontFamily: "inherit",
                          borderRadius: 12,
                          padding: 11,
                          marginBottom: 7,
                          fontSize: 13.5,
                          cursor: samplePicked ? "default" : "pointer",
                          transition:
                            "background .18s ease, border-color .18s ease, color .18s ease",
                        }}
                      >
                        <span>
                          <MathText text={o.text} />
                        </span>
                        {picked && sampleCorrect != null && <b>{sampleCorrect ? "✓" : "✗"}</b>}
                      </button>
                    );
                  })}
                  {samplePicked && sampleCorrect != null && (
                    <div
                      style={{
                        marginTop: 8,
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: sampleCorrect ? "var(--green-d)" : "var(--live)",
                        animation: reduceMotion ? undefined : "mpRise .3s ease both",
                      }}
                    >
                      {sampleCorrect ? t(lang, "ob_sample_correct") : t(lang, "ob_sample_wrong")}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <div
                style={{
                  width: 134,
                  height: 134,
                  borderRadius: 42,
                  background: `color-mix(in srgb, ${cur.accent} 14%, transparent)`,
                  display: "grid",
                  placeItems: "center",
                  animation: reduceMotion ? undefined : "mpPop .5s ease both",
                }}
              >
                {heroIcon(slide as 0 | 1 | 2 | 3, cur.accent, 64)}
              </div>
              {slide === 0 && firstName && (
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 750,
                    color: cur.accent,
                    marginTop: 22,
                    animation: reduceMotion ? undefined : "mpRise .4s ease .05s both",
                  }}
                >
                  {t(lang, "ob_hello").replace("{name}", firstName)}
                </div>
              )}
              <div
                style={{
                  fontSize: "clamp(20px, 5.5vw, 25px)",
                  fontWeight: 850,
                  marginTop: slide === 0 && firstName ? 6 : 30,
                  letterSpacing: "-.3px",
                  animation: reduceMotion ? undefined : "mpRise .4s ease .1s both",
                }}
              >
                {t(lang, cur.tKey)}
              </div>
              <div
                style={{
                  fontSize: "clamp(13px, 3.6vw, 15px)",
                  color: "var(--muted)",
                  marginTop: 13,
                  lineHeight: 1.62,
                  maxWidth: 300,
                  animation: reduceMotion ? undefined : "mpRise .4s ease .16s both",
                }}
              >
                {t(lang, cur.dKey)}
              </div>
            </>
          )}
        </div>

        <div style={{ marginBottom: 22 }}>
          <ProgressDots index={2 + slide} active={cur.accent} inactive="var(--surface-2)" />
        </div>
        <button
          onClick={slideNext}
          style={{
            width: "100%",
            border: "none",
            borderRadius: 15,
            background: cur.ctaBg,
            color: "#fff",
            fontWeight: 800,
            fontSize: 16,
            padding: 16,
            cursor: "pointer",
            boxShadow: "0 10px 24px rgba(0,0,0,.16)",
          }}
        >
          {slide < SLIDES.length - 1 ? t(lang, "ob_next") : t(lang, "ob_start")}
        </button>
      </div>
    </div>
  );
}

function BackBtn({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-label="Ortga"
      style={{
        width: 38,
        height: 38,
        border: "none",
        borderRadius: 12,
        background: "var(--surface)",
        boxShadow: "var(--shadow)",
        display: "grid",
        placeItems: "center",
        cursor: "pointer",
        color: "var(--text)",
      }}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M15 18l-6-6 6-6" />
      </svg>
    </button>
  );
}

function Circle({
  top,
  left,
  right,
  bottom,
  size,
  a,
  tint,
}: {
  top?: number;
  left?: number;
  right?: number;
  bottom?: number;
  size: number;
  a: number;
  tint?: string;
}) {
  return (
    <div
      style={{
        position: "absolute",
        top,
        left,
        right,
        bottom,
        width: size,
        height: size,
        borderRadius: "50%",
        background: tint
          ? `color-mix(in srgb, ${tint} ${Math.round(a * 100)}%, transparent)`
          : `rgba(255,255,255,${a})`,
      }}
    />
  );
}
