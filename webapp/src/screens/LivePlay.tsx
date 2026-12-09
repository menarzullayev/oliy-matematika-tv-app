import { useEffect, useRef, useState, type CSSProperties } from "react";
import { MathText } from "../MathText";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { haptic } from "../telegram";
import { useBottomButton } from "../useBottomButton";
import { getSocket } from "../socket";
import type { LiveTestDetail, LiveJoinResult, Leaderboard, LiveAnswerResult } from "../types";

/**
 * Live play — .dc.html spec `vals_live_play` / `isLivePlay` (1439-1476) 1:1 restyle.
 * Har-savol tezlik-bonus taymer bari, decimal joriy ball, jonli reyting paneli,
 * savol + variantlar, feedback (+/- ball chipи).
 *
 * ⚠️ FIX-6 idempotentlik AYNAN saqlanadi (faqat ko'rinish qayta bezaldi):
 *   • options disabled={busy || feedback !== null}
 *   • busy answer_result socket handler ichida tozalanadi (300ms timer EMAS)
 *   • questionId-korrelatsiya guard'i (eskirgan natijani rad etadi)
 *   • 6s watchdog (natija yo'qolsa qayta urinishga ruxsat)
 *   • haptic to'g'ri/xato
 * Server tomonда ball hisoblanadi (r.score). Taymer bari — faqat vizual (avto-submit yo'q).
 */

const WINDOW = 15000; // vizual taymer oynasi (ms) — faqat ko'rinish, avto-submit yo'q

const fill: CSSProperties = {
  position: "fixed",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  background: "var(--canvas)",
  color: "var(--text)",
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};

export function LivePlay({
  lang,
  test,
  join,
  onBack,
}: {
  lang: Lang;
  test: LiveTestDetail;
  join: LiveJoinResult;
  onBack: () => void;
}) {
  const [i, setI] = useState(0);
  const [feedback, setFeedback] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [pickedSet, setPickedSet] = useState<string[]>([]); // multi_select: yuborishdan oldingi belgilar
  const [score, setScore] = useState(join.score);
  const [gain, setGain] = useState<{ delta: number; correct: boolean; timedOut: boolean } | null>(
    null,
  );
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const q = test.questions[i];
  const socketRef = useRef(getSocket());
  const qIdRef = useRef<string | undefined>(q?.id);
  qIdRef.current = q?.id; // [FIX-6] joriy savol id — natija korrelatsiyasi uchun
  const scoreRef = useRef(join.score);
  const feedbackRef = useRef<boolean | null>(null);
  feedbackRef.current = feedback;
  const qStartRef = useRef(Date.now());

  useEffect(() => {
    const socket = socketRef.current;
    const onLeaderboard = (b: Leaderboard) => setBoard(b);
    const onAnswerResult = (r: LiveAnswerResult) => {
      // [FIX-6] boshqa (eskirgan) savolning natijasini rad etamiz
      if (r.questionId && qIdRef.current && r.questionId !== qIdRef.current) return;
      setBusy(false);
      setFeedback(r.isCorrect);
      const delta = +(r.score - scoreRef.current).toFixed(1);
      scoreRef.current = r.score;
      setScore(r.score);
      setGain({ delta, correct: r.isCorrect, timedOut: !!r.timedOut });
      haptic(r.isCorrect ? "success" : "error");
    };
    socket.on("leaderboard_update", onLeaderboard);
    socket.on("answer_result", onAnswerResult);
    socket.emit("join_session", { liveTestId: test.id });
    return () => {
      socket.off("leaderboard_update", onLeaderboard);
      socket.off("answer_result", onAnswerResult);
    };
  }, [test.id]);

  // Vizual taymer — har savolда qayta boshlanadi, javobдан keyin muzlaydi (behavior'ga ta'sir yo'q).
  // [FIX-3b] question_view — server perQuestionSeconds bo'lsa shu yerdan deadline hisoblaydi (additive).
  useEffect(() => {
    qStartRef.current = Date.now();
    setElapsed(0);
    if (q) socketRef.current.emit("question_view", { sessionId: join.sessionId });
    const id = setInterval(() => {
      if (feedbackRef.current !== null) return;
      setElapsed(Math.min(WINDOW, Date.now() - qStartRef.current));
    }, 100);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [i]);

  const isMulti = q?.type === "multi_select";

  /** multi_select: faqat belgilaydi (server'ga yubormaydi) — butun to'plam BITTA atomik yuboriladi [EVID-038]. */
  function toggle(optId: string) {
    if (busy || feedback !== null) return;
    setPickedSet((s) => (s.includes(optId) ? s.filter((x) => x !== optId) : [...s, optId]));
  }

  function submitMulti() {
    if (busy || feedback !== null || !q || pickedSet.length === 0) return;
    setPicked(pickedSet.join(","));
    setBusy(true);
    socketRef.current.emit("answer", {
      sessionId: join.sessionId,
      questionId: q.id,
      optionIds: pickedSet,
    });
    setTimeout(() => setBusy(false), 6000);
  }

  function pick(optId: string) {
    if (isMulti) return toggle(optId);
    if (busy || feedback !== null || !q) return;
    setPicked(optId);
    setBusy(true); // [FIX-6] natija kelguncha bloklangan (300ms timer emas)
    socketRef.current.emit("answer", {
      sessionId: join.sessionId,
      questionId: q.id,
      optionId: optId,
    });
    // Xavfsizlik: natija yo'qolsa 6s dan keyin qayta urinishga ruxsat.
    setTimeout(() => setBusy(false), 6000);
  }

  function next() {
    setFeedback(null);
    setPicked(null);
    setPickedSet([]);
    setGain(null);
    if (i + 1 < test.questions.length) {
      setI(i + 1);
    } else {
      socketRef.current.emit("complete", { sessionId: join.sessionId });
      setDone(true);
    }
  }

  // [BottomButton] multi-select "Javobni yuborish" va "Keyingi/Yakunlash" — Telegram pastki tugmasida;
  // qo'llab-quvvatlanmasa sahifa ichidagi tugmalar ko'rinadi (ikkalasi birga hech qachon).
  const liveAnswered = feedback !== null;
  const nativePrimary = useBottomButton({
    text: liveAnswered
      ? i + 1 < test.questions.length
        ? t(lang, "next")
        : t(lang, "finish")
      : t(lang, "live_submit_multi"),
    visible: !done && !!q && (liveAnswered || isMulti),
    enabled: liveAnswered ? true : !busy && pickedSet.length > 0,
    progress: !liveAnswered && busy,
    onClick: () => (liveAnswered ? next() : submitMulti()),
  });

  const frac = Math.max(0, Math.min(1, 1 - elapsed / WINDOW));
  const tcol = frac > 0.5 ? "#22c55e" : frac > 0.25 ? "#f59e0b" : "#ef4444";

  const boardPanel = (compact: boolean) => {
    const rows = board?.leaderboard.slice(0, compact ? 3 : 5) ?? [];
    if (rows.length === 0) return null;
    return (
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: compact ? 13 : 14,
          padding: compact ? 7 : 8,
          marginBottom: compact ? 14 : 0,
          boxShadow: "var(--shadow)",
        }}
      >
        {rows.map((r) => (
          <div
            key={r.userId}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: compact ? "5px 8px" : "6px 9px",
              borderRadius: 10,
              marginBottom: 4,
              background: "var(--surface-2)",
            }}
          >
            <span
              style={{ width: compact ? 18 : 20, fontWeight: 800, fontSize: compact ? 11 : 12 }}
            >
              {r.rank}
            </span>
            <div
              style={{
                width: compact ? 24 : 28,
                height: compact ? 24 : 28,
                borderRadius: "50%",
                background: "#2AABEE",
                display: "grid",
                placeItems: "center",
                color: "#fff",
                fontSize: compact ? 10 : 11,
                fontWeight: 800,
              }}
            >
              {(r.fullName ?? "?").trim()[0]?.toUpperCase() ?? "?"}
            </div>
            <span
              style={{
                flex: 1,
                textAlign: "left",
                fontSize: compact ? 12 : 13,
                fontWeight: 600,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {r.fullName ?? r.userId.slice(0, 6)} {r.isCompleted ? "✓" : ""}
            </span>
            <b style={{ fontSize: compact ? 12 : 13 }}>{r.score}</b>
          </div>
        ))}
      </div>
    );
  };

  // ─────── Yakunlandi ───────
  if (done) {
    return (
      <div style={fill}>
        <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
          <div
            style={{
              maxWidth: 640,
              margin: "0 auto",
              padding: "16px 16px 40px",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: 56, animation: "mpPop .5s ease both" }}>🏁</div>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>{t(lang, "points_word")}</div>
            <div style={{ fontSize: 40, fontWeight: 850, color: "var(--live)" }}>{score}</div>
            <div
              style={{
                fontSize: 14,
                fontWeight: 750,
                margin: "16px 2px 8px",
                textAlign: "left",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Icon name="trophy" color="var(--gold)" size={16} />
              {t(lang, "leaderboard_word")}
            </div>
            {board && board.leaderboard.length > 0 ? (
              boardPanel(false)
            ) : (
              <p style={{ opacity: 0.6, fontSize: 13 }}>{t(lang, "leaderboard_empty")}</p>
            )}
            <button
              onClick={onBack}
              style={{
                width: "100%",
                marginTop: 16,
                border: "none",
                borderRadius: 14,
                background: "var(--live)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 14.5,
                padding: 14,
                cursor: "pointer",
              }}
            >
              {t(lang, "back")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ─────── Savol yo'q ───────
  if (!q) {
    return (
      <div style={fill}>
        <div style={{ margin: "auto", textAlign: "center", padding: 24 }}>
          <p style={{ opacity: 0.6 }}>{t(lang, "no_question")}</p>
          <button
            onClick={onBack}
            style={{
              marginTop: 16,
              border: "none",
              borderRadius: 12,
              background: "var(--live)",
              color: "#fff",
              fontWeight: 700,
              fontSize: 14,
              padding: "12px 20px",
              cursor: "pointer",
            }}
          >
            {t(lang, "back")}
          </button>
        </div>
      </div>
    );
  }

  const answered = feedback !== null;

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 40px" }}>
          {/* Hisoblagich + taymer + ball */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 8,
            }}
          >
            <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 600 }}>
              {i + 1} / {test.questions.length}
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <b
                style={{
                  fontSize: 13,
                  color: tcol,
                  fontVariantNumeric: "tabular-nums",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 3,
                }}
              >
                <Icon name="clock" color={tcol} size={13} />
                {(frac * (WINDOW / 1000)).toFixed(1)}s
              </b>
              <b style={{ color: "var(--live)", fontSize: 14 }}>⚡ {score}</b>
            </div>
          </div>

          {/* Taymer bari (vizual) */}
          <div
            style={{
              height: 6,
              borderRadius: 999,
              background: "var(--surface-2)",
              overflow: "hidden",
              marginBottom: 12,
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${Math.round(frac * 100)}%`,
                background: tcol,
                borderRadius: 999,
                transition: "width .12s linear",
              }}
            />
          </div>

          {/* Jonli reyting paneli */}
          {boardPanel(true)}

          {/* Savol */}
          <div style={{ fontSize: 17, fontWeight: 750, lineHeight: 1.35, marginBottom: 14 }}>
            <MathText text={q.content} />
          </div>

          {isMulti && !answered && (
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", marginBottom: 8 }}>
              {t(lang, "live_multi_hint")}
            </div>
          )}
          {/* Variantlar */}
          {q.options.map((o) => {
            let bg = "var(--surface)";
            let bd = "var(--border)";
            let cl = "var(--text)";
            let op = 1;
            let mark = "";
            const chosen = isMulti ? pickedSet.includes(o.id) : o.id === picked;
            if (isMulti && !answered && chosen) {
              bg = "var(--surface-2)";
              bd = "var(--live)";
              mark = "☑";
            } else if (isMulti && !answered) {
              mark = "☐";
            }
            if (answered) {
              if (feedback === true && chosen) {
                bg = "var(--correct-bg)";
                bd = "var(--green)";
                cl = "var(--green-d)";
                mark = "✓";
              } else if (feedback === false && chosen) {
                bg = "var(--wrong-bg)";
                bd = "var(--live)";
                cl = "var(--live)";
                mark = "✗";
              } else {
                op = 0.5;
              }
            }
            return (
              <button
                key={o.id}
                onClick={() => pick(o.id)}
                disabled={busy || feedback !== null}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  justifyContent: "space-between",
                  background: bg,
                  border: `1.5px solid ${bd}`,
                  color: cl,
                  opacity: op,
                  borderRadius: 13,
                  padding: 13,
                  marginBottom: 8,
                  cursor: answered ? "default" : "pointer",
                  boxShadow: "var(--shadow)",
                  textAlign: "left",
                  fontSize: 14,
                }}
              >
                <span style={{ flex: 1 }}>
                  <MathText text={o.text} />
                </span>
                <span style={{ fontWeight: 800 }}>{mark}</span>
              </button>
            );
          })}

          {isMulti && !answered && !nativePrimary && (
            <button
              onClick={submitMulti}
              disabled={busy || pickedSet.length === 0}
              style={{
                width: "100%",
                border: "none",
                borderRadius: 13,
                background: "var(--live)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 15,
                padding: 14,
                cursor: pickedSet.length === 0 || busy ? "default" : "pointer",
                opacity: pickedSet.length === 0 || busy ? 0.5 : 1,
                marginTop: 4,
              }}
            >
              {t(lang, "live_submit_multi")}
            </button>
          )}

          {/* Feedback + gain + next */}
          {answered && (
            <>
              {gain && (
                <div
                  style={{
                    textAlign: "center",
                    fontSize: 15,
                    fontWeight: 800,
                    color: gain.correct ? "#16a34a" : "#ef4444",
                    margin: "6px 0 10px",
                  }}
                >
                  {gain.correct ? "✅ " : "❌ "}
                  {gain.delta > 0 ? "+" : ""}
                  {gain.delta} {t(lang, "points_word")}
                  {gain.timedOut && (
                    <div
                      style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", marginTop: 4 }}
                    >
                      {t(lang, "live_timed_out")}
                    </div>
                  )}
                </div>
              )}
              {!nativePrimary && (
                <button
                  onClick={next}
                  style={{
                    width: "100%",
                    border: "none",
                    borderRadius: 13,
                    background: "var(--live)",
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: 15,
                    padding: 14,
                    cursor: "pointer",
                  }}
                >
                  {i + 1 < test.questions.length ? t(lang, "next") : t(lang, "finish")}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
