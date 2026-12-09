import { useEffect, useMemo, useState } from "react";
import { isPracticeKind } from "@malakapro/shared";
import { getAttemptReview } from "../api";
import type { ReviewTopicAgg } from "../types";
import { Icon } from "../icons";
import { t } from "../i18n";
import { RaschCard } from "./RaschCard";
import type { Lang } from "../i18n";
import type { FinishResult } from "../types";

/**
 * Result — .dc.html spec `isResult` (587-636) 1:1.
 * Katta progress RING (mpRing), verdict ikonka (award/target), 4 stat plitka,
 * mukofot (XP/streak/rank), confetti (o'tганда), sertifikat CTA (o'tган && pct>=80),
 * to'liq tahlil (review) + testlarga qaytish tugmalari.
 *
 * Drop-in almashtiruv: eski inline `Result` bilan bir xil asosiy props
 * ({ lang, result, onBack }) + yangi onReview/onCert (App router ulaydi).
 * [T16] passed/skipped/certEligible SERVER'dan keladi (regex/hardcode yo'q) —
 * halol-data; XP/rank backend'дан kelmaydi (derivativ ko'rsatma).
 */

const RING_CIRC = 339; // 2·π·54, spec bilan bir xil (r=54)

const CONFETTI_COLORS = ["#2AABEE", "#8b5cf6", "#f59e0b", "#22c55e", "#ef4444"];

export function TestResult({
  lang,
  result,
  onBack,
  onReview,
  onCert,
  onRetry,
  onNext,
  onShare,
  onPractice,
}: {
  lang: Lang;
  result: FinishResult;
  onBack: () => void;
  onReview: () => void;
  onCert: () => void;
  /** [T29] qayta urinish (testId bo'lganda) */
  onRetry?: () => void;
  /** [T29] keyingi mavjud test (topilganda) */
  onNext?: () => void;
  /** [T33] natijani Telegram orqali ulashish (server-tayyorlangan karta) */
  onShare?: () => void;
  /** [PAST] yiqilgach xatolar ustida ishlash */
  onPractice?: () => void;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(result.percentage)));
  // [T34] Bosqichli reveal: foiz count-up (~0.9s), verdikt kechikib chiqadi
  const [shownPct, setShownPct] = useState(0);
  const [verdictIn, setVerdictIn] = useState(false);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const DUR = 900;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / DUR);
      setShownPct(Math.round(pct * (1 - Math.pow(1 - k, 3)))); // ease-out
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    const vt = setTimeout(() => setVerdictIn(true), 750);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(vt);
    };
  }, [pct]);
  const perfect = pct === 100;

  // [T12] Mashq (practice/mistakes/review) — verdiktsiz, bosimsiz natija
  const isPractice = isPracticeKind(result.kind);

  // [PAST] Mavzu kesimi natija ekranida ham (ilgari faqat AttemptReview'da edi)
  const [topics, setTopics] = useState<ReviewTopicAgg[]>([]);
  useEffect(() => {
    if (isPractice) return;
    let alive = true;
    void getAttemptReview(result.attemptId, lang)
      .then((r) => {
        if (alive) setTopics(r.byTopic ?? []);
      })
      .catch(() => {
        /* mavzu kesimi yo'q — blok chiqmaydi (halol) */
      });
    return () => {
      alive = false;
    };
  }, [result.attemptId, lang, isPractice]);
  // [T16] O'tdi/o'tmadi va sertifikat — server-rasmiy (client regex/hardcode emas)
  const pass = result.passed;
  const color = isPractice ? "var(--brand)" : pass ? "#10b981" : "#ef4444";
  const skipped = Math.max(0, result.skipped ?? 0);
  const wrong = Math.max(0, result.total - result.score - skipped);
  const canCert = !isPractice && result.certEligible;

  const confetti = useMemo(
    () =>
      pass && !isPractice
        ? Array.from({ length: 16 }).map((_, n) => ({
            left: `${n * 6.2 + 3}%`,
            bg: CONFETTI_COLORS[n % 5],
            dur: `${1.1 + (n % 5) * 0.25}s`,
            delay: `${(n % 4) * 0.1}s`,
          }))
        : [],
    [pass, isPractice],
  );

  const stats = [
    { n: result.total, l: t(lang, "st_total"), c: "var(--text)" },
    { n: result.score, l: t(lang, "st_correct"), c: "#22c55e" },
    { n: wrong, l: t(lang, "st_wrong"), c: "#ef4444" },
    { n: skipped, l: t(lang, "st_skip"), c: "var(--muted)" }, // [T16] endi real
  ];

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        overflowY: "auto",
        overflowX: "hidden",
        background: "var(--canvas)",
        color: "var(--text)",
        fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
      }}
      className="noscroll"
    >
      <div
        style={{
          maxWidth: 560,
          margin: "0 auto",
          padding: "16px 16px 40px",
          textAlign: "center",
          position: "relative",
        }}
      >
        {/* Confetti */}
        {pass && !isPractice && (
          <div
            style={{ position: "absolute", inset: "0 0 auto 0", height: 1, pointerEvents: "none" }}
          >
            {confetti.map((c, n) => (
              <span
                key={n}
                style={{
                  position: "absolute",
                  top: 0,
                  left: c.left,
                  width: 8,
                  height: 12,
                  borderRadius: 2,
                  background: c.bg,
                  animation: `mpConf ${c.dur} ease-in ${c.delay} forwards`,
                }}
              />
            ))}
          </div>
        )}

        {/* Progress RING */}
        <div
          style={{
            marginTop: 16,
            position: "relative",
            display: "inline-grid",
            placeItems: "center",
            animation: "mpPop .5s ease both",
          }}
        >
          <svg
            width="160"
            height="160"
            viewBox="0 0 128 128"
            style={{ transform: "rotate(-90deg)" }}
          >
            <circle cx="64" cy="64" r="54" fill="none" stroke="var(--surface-2)" strokeWidth="11" />
            <circle
              cx="64"
              cy="64"
              r="54"
              fill="none"
              stroke={color}
              strokeWidth="11"
              strokeLinecap="round"
              strokeDasharray={RING_CIRC}
              style={{
                strokeDashoffset: Math.round(RING_CIRC * (1 - pct / 100)),
                transition: "stroke-dashoffset 1s ease .2s",
                animation: "mpRing 1s ease .2s both",
              }}
            />
            {/* [T32] Chegara belgilari: o'tish va sertifikat (server qiymatlari) */}
            {(isPractice ? [] : [result.passThreshold, result.certThreshold])
              .filter((v, ix, arr) => v > 0 && v < 100 && arr.indexOf(v) === ix)
              .map((thr) => (
                <line
                  key={thr}
                  x1="64"
                  y1="4"
                  x2="64"
                  y2="15"
                  stroke="var(--muted)"
                  strokeWidth="2.5"
                  opacity=".55"
                  transform={`rotate(${(thr / 100) * 360 + 90} 64 64)`}
                />
              ))}
          </svg>
          <div style={{ position: "absolute", textAlign: "center" }}>
            <div style={{ fontSize: 40, fontWeight: 850, color, lineHeight: 1 }}>{shownPct}%</div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
              {result.score} / {result.total} {t(lang, "correct_of")}
            </div>
          </div>
        </div>

        {/* Verdict — [T34] kechikkan kirish */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            fontSize: 24,
            fontWeight: 800,
            marginTop: 14,
            opacity: verdictIn ? 1 : 0,
            transform: verdictIn ? "translateY(0)" : "translateY(6px)",
            transition: "all .4s ease",
          }}
        >
          <Icon name={isPractice ? "tests" : pass ? "award" : "target"} color={color} size={26} />
          {isPractice
            ? t(lang, "prac_done_title")
            : perfect
              ? t(lang, "res_perfect")
              : pass
                ? t(lang, "passed_word")
                : t(lang, "failed_word")}
        </div>

        {/* Ball line */}
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            gap: 16,
            margin: "12px 0 2px",
            fontSize: 12.5,
            color: "var(--muted)",
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="target" color="var(--muted)" size={15} /> {t(lang, "ball_word")}:{" "}
            {result.score} / {result.total}
          </span>
        </div>

        {/* [T19] Oldingi urinish bilan trend — faqat haqiqiy oldingi urinish bo'lsa */}
        {!isPractice && result.previousPercentage != null && (
          <div
            style={{
              marginTop: 8,
              fontSize: 12.5,
              fontWeight: 800,
              color:
                pct > result.previousPercentage
                  ? "#16a34a"
                  : pct < result.previousPercentage
                    ? "#ef4444"
                    : "var(--muted)",
            }}
          >
            {pct > result.previousPercentage
              ? `↑ ${t(lang, "res_trend_up", { d: String(pct - result.previousPercentage) })}`
              : pct < result.previousPercentage
                ? `↓ ${t(lang, "res_trend_down", { d: String(result.previousPercentage - pct) })}`
                : t(lang, "res_trend_same")}
          </div>
        )}

        {/* 4 stat plitka */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr 1fr 1fr",
            gap: 8,
            margin: "18px 0 2px",
          }}
        >
          {stats.map((st) => (
            <div
              key={st.l}
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: "11px 4px",
                boxShadow: "var(--shadow)",
              }}
            >
              <div style={{ fontSize: 19, fontWeight: 850, color: st.c, lineHeight: 1 }}>
                {st.n}
              </div>
              <div
                style={{ fontSize: 9, color: "var(--muted)", letterSpacing: ".03em", marginTop: 4 }}
              >
                {st.l}
              </div>
            </div>
          ))}
        </div>

        {/* Mukofot bloki (XP/seriya/rank) olib tashlandi — server FinishResult'да
            bu qiymatlar YO'Q (faqat score/total/percentage/status). Soxta mukofot
            ko'rsatmaymiz (INTEGRITY). */}

        {/* Sertifikat CTA */}
        {canCert && (
          <button
            onClick={onCert}
            style={{
              width: "100%",
              marginTop: 14,
              border: "none",
              borderRadius: 14,
              background: "linear-gradient(120deg,#10b981,#059669)",
              color: "#fff",
              fontWeight: 800,
              fontSize: 14.5,
              padding: 14,
              cursor: "pointer",
              boxShadow: "0 8px 20px rgba(16,185,129,.32)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            🎓 {t(lang, "get_cert")}
          </button>
        )}

        {/* [PAST] Mavzular kesimida — faqat real topicId biriktirilgan savollar */}
        {topics.length >= 2 && (
          <div
            style={{
              marginTop: 16,
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 16,
              padding: 14,
              boxShadow: "var(--shadow)",
              textAlign: "left",
            }}
          >
            <div
              style={{
                fontSize: 11,
                fontWeight: 800,
                color: "var(--muted)",
                textTransform: "uppercase",
                letterSpacing: ".04em",
                marginBottom: 8,
              }}
            >
              {t(lang, "res_topics")}
            </div>
            {topics.map((tp) => (
              <div key={tp.topicId} style={{ marginTop: 9 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                >
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      marginRight: 8,
                    }}
                  >
                    {tp.name}
                  </span>
                  <span style={{ color: tp.accuracy >= 60 ? "#16a34a" : "#ef4444", flex: "none" }}>
                    {tp.accuracy}%
                  </span>
                </div>
                <div
                  style={{
                    height: 5,
                    borderRadius: 999,
                    background: "var(--surface-2)",
                    overflow: "hidden",
                    marginTop: 4,
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${tp.accuracy}%`,
                      background: tp.accuracy >= 60 ? "#22c55e" : "#ef4444",
                      borderRadius: 999,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* [PAST] Yiqilgach xatolar ustida ishlash — konstruktiv chiqish */}
        {!isPractice && !pass && onPractice && (
          <button
            onClick={onPractice}
            style={{
              width: "100%",
              marginTop: 14,
              border: "none",
              borderRadius: 14,
              background: "linear-gradient(120deg,#8b5cf6,#6366f1)",
              color: "#fff",
              fontWeight: 800,
              fontSize: 14.5,
              padding: 14,
              cursor: "pointer",
              boxShadow: "0 8px 20px rgba(139,92,246,.28)",
            }}
          >
            🔁 {t(lang, "res_practice")}
          </button>
        )}

        {/* [T32] Sertifikat near-miss — 60–79% oralig'ida haqiqiy imkoniyatni ko'rsatamiz */}
        {!isPractice && pass && !canCert && result.certThreshold > pct && (
          <div
            style={{
              marginTop: 14,
              padding: "12px 14px",
              borderRadius: 14,
              background: "linear-gradient(120deg,rgba(245,158,11,.12),rgba(245,158,11,.05))",
              border: "1px solid rgba(245,158,11,.35)",
              color: "var(--text)",
              fontSize: 13,
              fontWeight: 700,
              lineHeight: 1.45,
              textAlign: "center",
            }}
          >
            🎓 {t(lang, "res_cert_near", { n: String(result.certThreshold - pct) })}
          </div>
        )}

        {/* [T29] Davomlovchi CTA'lar — boshi berk ekran emas */}
        {(onRetry || onNext) && (
          <div style={{ display: "flex", gap: 9, marginTop: 14 }}>
            {onRetry && (
              <button
                onClick={onRetry}
                style={{
                  flex: 1,
                  border: pass ? "1.5px solid var(--border)" : "none",
                  borderRadius: 14,
                  background: pass ? "var(--surface)" : "var(--brand)",
                  color: pass ? "var(--text)" : "#fff",
                  fontWeight: 800,
                  fontSize: 14,
                  padding: 13,
                  cursor: "pointer",
                }}
              >
                🔁 {t(lang, "res_retry")}
              </button>
            )}
            {onNext && (
              <button
                onClick={onNext}
                style={{
                  flex: 1,
                  border: pass ? "none" : "1.5px solid var(--border)",
                  borderRadius: 14,
                  background: pass ? "var(--brand)" : "var(--surface)",
                  color: pass ? "#fff" : "var(--text)",
                  fontWeight: 800,
                  fontSize: 14,
                  padding: 13,
                  cursor: "pointer",
                }}
              >
                {t(lang, "res_next")} →
              </button>
            )}
          </div>
        )}

        {/* [T33] Ulashish — soxtalashtirib bo'lmaydigan server-karta */}
        {!isPractice && <RaschCard lang={lang} attemptId={result.attemptId} />}
        {!isPractice && onShare && (
          <button
            onClick={onShare}
            style={{
              width: "100%",
              marginTop: 9,
              border: "1.5px solid var(--border)",
              borderRadius: 14,
              background: "var(--surface)",
              color: "var(--text)",
              fontWeight: 800,
              fontSize: 14,
              padding: 13,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            📤 {t(lang, "share_word")}
          </button>
        )}

        {/* To'liq tahlil */}
        <button
          onClick={onReview}
          style={{
            width: "100%",
            marginTop: 9,
            border: "1.5px solid var(--brand)",
            borderRadius: 14,
            background: "var(--surface)",
            color: "var(--brand)",
            fontWeight: 800,
            fontSize: 14,
            padding: 13,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          🔍 {t(lang, "review_answers")}
        </button>

        {/* Ortga */}
        <button
          onClick={onBack}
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
          {t(lang, "back_to_tests")}
        </button>
      </div>
    </div>
  );
}
