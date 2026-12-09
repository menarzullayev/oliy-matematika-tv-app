import { useEffect, useState } from "react";
import { MathText } from "../MathText";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import type { AttemptReviewResult } from "../types";
import { getAttemptReview } from "../api";
import { softColor } from "../theme";

/**
 * Attempt review — .dc.html spec `isAttempt` (639-702) uslubida.
 * Xulosa hero-kartasi (halqa + verdict + 4 stat + ball chizig'i) 1:1 + real
 * per-savol tahlil (GET /attempts/:id/review — server AnswerLog'дан quradi,
 * FAQAT status==="completed" bo'lganda, adolat qoidasiga mos).
 * [T16] Xulosa TO'LIQ server summary'sidan — client regex/fallback yo'q,
 * TestResult bilan bir xil raqam kafolatlanadi.
 */

const RING_CIRC = 339; // r=54
const GOOD = "#16a34a";
const BAD = "#ef4444";

export function AttemptReview({
  lang,
  attemptId,
  onBack,
  onRetry,
}: {
  lang: Lang;
  attemptId: string;
  onBack: () => void;
  /** [T29] qayta urinish — review testId'si bilan chaqiriladi */
  onRetry?: (testId: string) => void;
}) {
  const [review, setReview] = useState<AttemptReviewResult | null>(null);
  const [loading, setLoading] = useState(true);
  // [T18] Tahlil filtri: hammasi / xatolar / tashlab ketilganlar
  const [filter, setFilter] = useState<"all" | "wrong" | "skip">("all");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void (async () => {
      try {
        const r = await getAttemptReview(attemptId, lang);
        if (alive) setReview(r);
      } catch {
        if (alive) setReview(null);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [attemptId, lang]);

  const s = review?.summary;
  const pct = s ? Math.max(0, Math.min(100, Math.round(s.percentage))) : 0;
  const pass = s?.passed ?? false;
  const color = pct >= 80 ? "#22c55e" : pct >= 60 ? "#f59e0b" : "#ef4444";
  const wrong = s ? Math.max(0, s.total - s.score - s.skipped) : 0;

  const stats = s
    ? [
        { n: s.total, l: t(lang, "st_total"), c: "var(--text)" },
        { n: s.score, l: t(lang, "st_correct"), c: "#22c55e" },
        { n: wrong, l: t(lang, "st_wrong"), c: "#ef4444" },
        { n: s.skipped, l: t(lang, "st_skip"), c: "var(--muted)" },
      ]
    : [];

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
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "10px 16px 40px" }}>
        {/* Xulosa hero — [T16] faqat server summary'si kelganda (soxta oraliq raqam yo'q) */}
        {s && (
          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 20,
              padding: 18,
              boxShadow: "var(--shadow)",
              marginTop: 10,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <div
                style={{
                  position: "relative",
                  flex: "none",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <svg
                  width="86"
                  height="86"
                  viewBox="0 0 128 128"
                  style={{ transform: "rotate(-90deg)" }}
                >
                  <circle
                    cx="64"
                    cy="64"
                    r="54"
                    fill="none"
                    stroke="var(--surface-2)"
                    strokeWidth="12"
                  />
                  <circle
                    cx="64"
                    cy="64"
                    r="54"
                    fill="none"
                    stroke={color}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRC}
                    style={{
                      strokeDashoffset: Math.round(RING_CIRC * (1 - pct / 100)),
                      transition: "stroke-dashoffset .9s ease .1s",
                    }}
                  />
                </svg>
                <div style={{ position: "absolute", fontSize: 20, fontWeight: 850, color }}>
                  {pct}%
                </div>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 7,
                    fontSize: 18,
                    fontWeight: 800,
                  }}
                >
                  <Icon name={pass ? "award" : "target"} color={color} size={24} />
                  {pass ? t(lang, "passed_word") : t(lang, "failed_word")}
                </div>
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr 1fr 1fr",
                gap: 9,
                marginTop: 16,
              }}
            >
              {stats.map((st) => (
                <div
                  key={st.l}
                  style={{
                    background: "var(--surface-2)",
                    borderRadius: 14,
                    padding: "11px 4px",
                    textAlign: "center",
                  }}
                >
                  <div style={{ fontSize: 20, fontWeight: 850, color: st.c, lineHeight: 1 }}>
                    {st.n}
                  </div>
                  <div
                    style={{
                      fontSize: 9,
                      color: "var(--muted)",
                      letterSpacing: ".04em",
                      marginTop: 4,
                    }}
                  >
                    {st.l}
                  </div>
                </div>
              ))}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 18,
                marginTop: 15,
                paddingTop: 14,
                borderTop: "1px solid var(--border)",
                fontSize: 12.5,
                color: "var(--muted)",
              }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Icon name="target" color="var(--muted)" size={15} /> {t(lang, "ball_word")}:{" "}
                {s.score} / {s.total}
              </span>
            </div>
          </div>
        )}

        {/* [T17] Mavzular kesimida — faqat real topic biriktirilgan savollar */}
        {review && review.byTopic.length >= 2 && (
          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 18,
              padding: 16,
              boxShadow: "var(--shadow)",
              marginTop: 14,
            }}
          >
            <div
              style={{
                fontSize: 11,
                fontWeight: 800,
                color: "var(--muted)",
                textTransform: "uppercase",
                letterSpacing: ".04em",
              }}
            >
              {t(lang, "topic_hdr")}
            </div>
            {review.byTopic.map((tp) => (
              <div key={tp.topicId} style={{ marginTop: 11 }}>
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
                      color: "var(--text)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      marginRight: 8,
                    }}
                  >
                    {tp.name}
                  </span>
                  <span style={{ color: tp.accuracy >= 60 ? "#16a34a" : "#ef4444", flex: "none" }}>
                    {tp.correct}/{tp.total} · {tp.accuracy}%
                  </span>
                </div>
                <div
                  style={{
                    height: 6,
                    borderRadius: 999,
                    background: "var(--surface-2)",
                    overflow: "hidden",
                    marginTop: 5,
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${tp.accuracy}%`,
                      borderRadius: 999,
                      background: tp.accuracy >= 60 ? "#22c55e" : "#ef4444",
                      opacity: 0.85,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Tahlil sarlavhasi + [T18] filtr */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "22px 2px 12px" }}>
          <span style={{ fontSize: 18, fontWeight: 800, flex: 1 }}>{t(lang, "analysis_hdr")}</span>
        </div>
        {review && review.questions.length > 0 && (
          <div
            style={{
              display: "flex",
              gap: 5,
              background: "var(--surface-2)",
              borderRadius: 12,
              padding: 4,
              marginBottom: 12,
            }}
          >
            {(
              [
                { k: "all", label: t(lang, "flt_all"), n: review.questions.length },
                {
                  k: "wrong",
                  label: t(lang, "flt_wrong"),
                  n: review.questions.filter((x) => !x.skipped && !x.isCorrect).length,
                },
                {
                  k: "skip",
                  label: t(lang, "flt_skip"),
                  n: review.questions.filter((x) => x.skipped).length,
                },
              ] as const
            ).map((f2) => (
              <button
                key={f2.k}
                onClick={() => setFilter(f2.k)}
                style={{
                  flex: 1,
                  border: "none",
                  borderRadius: 9,
                  padding: "8px 4px",
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: "pointer",
                  background: filter === f2.k ? "var(--surface)" : "transparent",
                  color: filter === f2.k ? "var(--text)" : "var(--muted)",
                  boxShadow: filter === f2.k ? "var(--shadow)" : "none",
                }}
              >
                {f2.label} ({f2.n})
              </button>
            ))}
          </div>
        )}

        {loading && (
          <div
            style={{
              textAlign: "center",
              padding: "30px 20px",
              color: "var(--faint)",
              fontSize: 13,
            }}
          >
            {t(lang, "loading")}
          </div>
        )}

        {/* Real per-savol kartalar */}
        {!loading && review && review.questions.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {review.questions
              .filter((q) =>
                filter === "all"
                  ? true
                  : filter === "wrong"
                    ? !q.skipped && !q.isCorrect
                    : q.skipped,
              )
              .map((q) => {
                const state = q.skipped ? "skip" : q.isCorrect ? "ok" : "bad";
                const accent = state === "ok" ? GOOD : state === "bad" ? BAD : "var(--faint)";
                return (
                  <div
                    key={q.questionId}
                    style={{
                      background: "var(--surface)",
                      border: `1px solid ${state === "skip" ? "var(--border)" : softColor(accent, 0.35)}`,
                      borderRadius: 15,
                      padding: 14,
                      boxShadow: "var(--shadow)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                      <span
                        style={{
                          width: 24,
                          height: 24,
                          flex: "none",
                          borderRadius: 999,
                          background: state === "skip" ? "var(--surface-2)" : accent,
                          color: state === "skip" ? "var(--muted)" : "#fff",
                          display: "grid",
                          placeItems: "center",
                          fontSize: 12,
                          fontWeight: 800,
                        }}
                      >
                        {q.order}
                      </span>
                      <div
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: 13.5,
                          fontWeight: 700,
                          lineHeight: 1.4,
                        }}
                      >
                        <MathText text={q.content} />
                      </div>
                      <Icon
                        name={state === "ok" ? "checkCircle" : state === "bad" ? "xCircle" : "help"}
                        color={accent}
                        size={19}
                      />
                    </div>
                    {q.skipped ? (
                      <div style={{ marginTop: 8, fontSize: 12, color: "var(--muted)" }}>
                        {t(lang, "review_skipped")}
                      </div>
                    ) : (
                      <div
                        style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 4 }}
                      >
                        <div
                          style={{ fontSize: 12, color: state === "bad" ? BAD : "var(--muted)" }}
                        >
                          {t(lang, "your_answer")}: <MathText text={q.yourText} />
                        </div>
                        {state === "bad" && (
                          <div style={{ fontSize: 12, color: GOOD }}>
                            {t(lang, "correct")}: <MathText text={q.correctText} />
                          </div>
                        )}
                      </div>
                    )}
                    {/* [T10] Izoh — bo'lsa, yakunlangan tahlilda har doim */}
                    {q.explanation && (
                      <div
                        style={{
                          marginTop: 9,
                          padding: "10px 12px",
                          borderRadius: 11,
                          background: "var(--surface-2)",
                          fontSize: 12,
                          color: "var(--text)",
                          lineHeight: 1.55,
                        }}
                      >
                        💡 <MathText text={q.explanation} />
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )}

        {/* Ma'lumot yo'q (tugallanmagan yoki xato) — halol izoh */}
        {!loading && (!review || review.questions.length === 0) && (
          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 16,
              padding: "18px 16px",
              boxShadow: "var(--shadow)",
              display: "flex",
              gap: 12,
              alignItems: "flex-start",
            }}
          >
            <Icon name="help" color="var(--brand)" size={22} />
            <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.55 }}>
              {t(lang, "review_unavailable")}
            </div>
          </div>
        )}

        {/* [T29] Qayta urinish — konstruktiv chiqish */}
        {onRetry && review?.testId && (
          <button
            onClick={() => onRetry(review.testId as string)}
            style={{
              width: "100%",
              marginTop: 18,
              border: "1.5px solid var(--brand)",
              borderRadius: 14,
              background: "var(--surface)",
              color: "var(--brand)",
              fontWeight: 800,
              fontSize: 14,
              padding: 13,
              cursor: "pointer",
            }}
          >
            🔁 {t(lang, "res_retry")}
          </button>
        )}

        {/* Ortga */}
        <button
          onClick={onBack}
          style={{
            width: "100%",
            marginTop: 18,
            border: "none",
            borderRadius: 14,
            background: "var(--brand)",
            color: "#fff",
            fontWeight: 800,
            fontSize: 14.5,
            padding: 15,
            cursor: "pointer",
            boxShadow: "0 8px 20px rgba(42,171,238,.32)",
          }}
        >
          {t(lang, "back_results")}
        </button>
      </div>
    </div>
  );
}
