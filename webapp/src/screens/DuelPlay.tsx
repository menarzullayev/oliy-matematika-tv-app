import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { MathText } from "../MathText";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { haptic } from "../telegram";
import { getSocket } from "../socket";
import { finishDuel } from "../api";
import type { DuelStart, DuelResult } from "../types";
import { opponentFromDuel } from "./DuelSearch";

/**
 * Duel play — .dc.html spec `vals_duel_play` / `isDuelPlay` (1529-1573, 4070-4100)
 * 1:1 restyle. Immersive full-screen. Siz-vs-raqib ball sarlavhasi (2 karta +
 * o'rtada qilich ikonka + har tomon 5 pip), raund/taymer, savol + variantlar,
 * raqib javob holati, ikkalasi javob bergach "Keyingi/Yakunlash" tugmasi.
 *
 * ⚠️ FIX-6 idempotentlik AYNAN saqlanadi (faqat ko'rinish qayta bezaldi):
 *   • options disabled={busy || feedback !== null}
 *   • busy `duel_answer_result` handler ichida tozalanadi (timer emas)
 *   • questionId-korrelatsiya guard'i (eskirgan natijani rad etadi)
 *   • 6s watchdog (natija yo'qolsa qayta urinishga ruxsat)
 *   • haptic to'g'ri/xato
 * MENING ballim server tomonда hisoblanadi (r.score); yakuniy natija
 * finishDuel(duelId) → DuelResult (winner server tomonда).
 *
 * INTEGRITY: BOT duel'да raqibning jonli ball/javobi faqat dekorativ
 * simulyatsiya (haqiqiy shaxs yo'q — zararsiz). REAL (vsBot=false) duel'да
 * esa serverdan real-vaqtda raqib holati kelmaydi (har ikki tomon mustaqil
 * o'z sur'atida o'ynaydi) — shu bois soxta javob/ball KO'RSATILMAYDI;
 * raqib nomi HAQIQIY, progress esa halol "—"/bo'sh holatda qoladi, yakuniy
 * (real) natija faqat finishDuel() orqali ochiladi.
 */

const TOTAL = 5;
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

type PipState = "win" | "lose" | "neutral" | "empty";
interface RoundResult {
  you: boolean;
  foe: boolean | null;
} // foe=null → real duel'да noma'lum (halol)

/**
 * [P15] Raund + taymer alohida memo-komponent — taymer har 100ms yangilanadi,
 * ilgari butun DuelPlay (variantlar, pip, sarlavha) qayta chizilardi. Endi faqat
 * shu blok re-render bo'ladi. `i` o'zgarganda (yangi savol) taymer qayta boshlanadi.
 */
const TimerBar = memo(function TimerBar({
  i,
  active,
  lang,
}: {
  i: number;
  active: boolean;
  lang: Lang;
}) {
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(Date.now());
  useEffect(() => {
    startRef.current = Date.now();
    setElapsed(0);
    if (!active) return;
    const id = setInterval(() => setElapsed(Math.min(WINDOW, Date.now() - startRef.current)), 100);
    return () => clearInterval(id);
  }, [active, i]);
  const frac = Math.max(0, Math.min(1, 1 - elapsed / WINDOW));
  const tcol = frac > 0.5 ? "#22c55e" : frac > 0.25 ? "#f59e0b" : "#ef4444";
  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 9,
        }}
      >
        <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 700 }}>
          {t(lang, "duel_round")} {i + 1}/{TOTAL}
        </span>
        {active && (
          <span
            style={{
              fontSize: 12,
              fontWeight: 800,
              color: tcol,
              display: "inline-flex",
              alignItems: "center",
              gap: 3,
            }}
          >
            <Icon name="clock" color={tcol} size={12} />
            {(frac * (WINDOW / 1000)).toFixed(1)}s
          </span>
        )}
      </div>
      {active && (
        <div
          style={{
            height: 5,
            borderRadius: 999,
            background: "var(--surface-2)",
            overflow: "hidden",
            marginBottom: 14,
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
      )}
    </>
  );
});

function pipColor(st: PipState): string {
  return st === "win"
    ? "#22c55e"
    : st === "lose"
      ? "#ef4444"
      : st === "neutral"
        ? "#94a3b8"
        : "var(--surface-2)";
}

export function DuelPlay({
  lang,
  start,
  onDone,
}: {
  lang: Lang;
  start: DuelStart;
  onDone: (r: DuelResult) => void;
}) {
  const [i, setI] = useState(0);
  const [feedback, setFeedback] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [pickedSet, setPickedSet] = useState<string[]>([]); // multi_select: yuborishdan oldingi belgilar
  const [busy, setBusy] = useState(false);
  const [score, setScore] = useState(0);
  const [gain, setGain] = useState<number>(0);
  // [O1] Faqat "raqib javob berdi" holati kuzatiladi — jonli ball/to'g'ri-xato EMAS
  // (client bot ballini bilmasligi kerak; server yakunда ochadi).
  const [foeAnswered, setFoeAnswered] = useState(false);
  const [rounds, setRounds] = useState<RoundResult[]>([]);
  const [disconnected, setDisconnected] = useState(false); // [P10] real-time uzilish
  const [explanation, setExplanation] = useState<string | null>(null); // [P8] javob izohi
  const [errFlash, setErrFlash] = useState(false); // [P19] socket xato (i18n banner)

  const isReal = !start.vsBot; // real raqib — dekorativ simulyatsiya taqiqlanadi
  const foe = opponentFromDuel(start, lang); // real bo'lsa HAQIQIY ism, aks holda halol bot
  const q = start.questions[i];

  const socketRef = useRef(getSocket());
  const qIdRef = useRef<string | undefined>(q?.id);
  qIdRef.current = q?.id; // [FIX-6] joriy savol id — natija korrelatsiyasi uchun
  const scoreRef = useRef(0);
  const feedbackRef = useRef<boolean | null>(null);
  feedbackRef.current = feedback;
  const foeAnsweredRef = useRef(false);
  foeAnsweredRef.current = foeAnswered;
  const foeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null); // [P14] busy watchdog

  // [O1] Bot "javob berdi" holatini belgilaydi (jonli ball/natija YO'Q — soxta emas).
  // Real duel'да chaqirilmaydi. Bot natijasi server score2'da, yakunда ochiladi.
  function foeAnswer() {
    if (isReal || foeAnsweredRef.current) return;
    foeAnsweredRef.current = true;
    setFoeAnswered(true);
  }

  // [FIX-6] duel_answer_result — server ballи, busy handler ichida tozalanadi.
  useEffect(() => {
    const socket = socketRef.current;
    const onResult = (r: {
      isCorrect: boolean;
      score: number;
      questionId?: string;
      explanation?: string | null;
    }) => {
      if (r.questionId && qIdRef.current && r.questionId !== qIdRef.current) return; // [FIX-6]
      setBusy(false);
      setFeedback(r.isCorrect);
      setExplanation(r.explanation ?? null); // [P8] o'rganish qatlami
      const delta = +(r.score - scoreRef.current).toFixed(1);
      scoreRef.current = r.score;
      setScore(r.score);
      setGain(delta);
      haptic(r.isCorrect ? "success" : "error");
    };
    // [O6] Real duel — raqib shu savolga javob berganda server xabar beradi.
    const onFoe = (d: { duelId: string; questionId?: string }) => {
      if (d.duelId !== start.duelId) return;
      foeAnsweredRef.current = true;
      setFoeAnswered(true);
    };
    // [P10] Uzilish/qayta-ulanish holati — foydalanuvchiga halol ko'rsatamiz.
    // socket.io avtomatik qayta ulanadi; banner faqat uzilgan oynada ko'rinadi.
    const onDisc = () => setDisconnected(true);
    const onConn = () => setDisconnected(false);
    // [P19] Server socket xatosini foydalanuvchiga i18n banner bilan bildiramiz
    // (server "message" o'zbekcha — uni ko'rsatmaymiz, generic tarjima chiqaramiz).
    const onErr = () => {
      setBusy(false);
      setErrFlash(true);
      setTimeout(() => setErrFlash(false), 3000);
    };
    socket.on("duel_answer_result", onResult);
    socket.on("duel_opponent_answered", onFoe);
    socket.on("disconnect", onDisc);
    socket.on("connect", onConn);
    socket.on("duel_error", onErr);
    return () => {
      socket.off("duel_answer_result", onResult);
      socket.off("duel_opponent_answered", onFoe);
      socket.off("disconnect", onDisc);
      socket.off("connect", onConn);
      socket.off("duel_error", onErr);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, []);

  // Har savolда: raqibni (BOT) tasodifiy vaqtда javob berishga rejalash.
  // [P15] Taymer artiq TimerBar ichida (elapsed shu komponent'ni re-render qiladi,
  // DuelPlay'ni emas).
  useEffect(() => {
    if (!isReal) {
      const foeTime = 1500 + Math.random() * 3000;
      foeTimerRef.current = setTimeout(foeAnswer, foeTime);
    }
    return () => {
      if (foeTimerRef.current) clearTimeout(foeTimerRef.current);
      if (watchdogRef.current) clearTimeout(watchdogRef.current); // [P14] dangling setBusy oldi
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [i]);

  const isMulti = q?.type === "multi_select";

  function pick(optId: string) {
    if (busy || feedback !== null || !q) return;
    if (isMulti) {
      // multi_select: faqat belgilaydi; butun to'plam submitMulti'da BITTA atomik yuboriladi [REQ-004]
      setPickedSet((s) => (s.includes(optId) ? s.filter((x) => x !== optId) : [...s, optId]));
      return;
    }
    send(optId);
  }

  function submitMulti() {
    if (pickedSet.length === 0) return;
    send(pickedSet);
  }

  function send(sel: string | string[]) {
    if (busy || feedback !== null || !q) return;
    setPicked(Array.isArray(sel) ? sel.join(",") : sel);
    setBusy(true); // [FIX-6] natija kelguncha bloklangan (300ms timer emas)
    socketRef.current.emit("duel_answer", {
      duelId: start.duelId,
      questionId: q.id,
      ...(Array.isArray(sel) ? { optionIds: sel } : { optionId: sel }),
    });
    // [P14] Xavfsizlik watchdog: natija yo'qolsa 6s dan keyin qayta urinishga ruxsat.
    // Ref'da saqlanadi — unmount/keyingi savolda tozalanadi (dangling setBusy oldi olinadi).
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = setTimeout(() => setBusy(false), 6000);
    // Raqib hali javob bermagan bo'lsa — tezroq javob berishга undash (spec 3755). Faqat BOT'да.
    if (!isReal && !foeAnsweredRef.current) {
      if (foeTimerRef.current) clearTimeout(foeTimerRef.current);
      foeTimerRef.current = setTimeout(foeAnswer, 700 + Math.random() * 900);
    }
  }

  async function next() {
    // [O1] raqib to'g'ri/xato natijasi client'da noma'lum — round.foe hamisha null;
    // pip "javob berdi" (bot) yoki "empty" (real, broadcast yo'q) sifatida chiziladi.
    const round: RoundResult = { you: feedback === true, foe: null };
    setRounds((r) => r.concat([round]));
    setFeedback(null);
    setPicked(null);
    setPickedSet([]);
    setGain(0);
    setExplanation(null);
    setFoeAnswered(false);
    foeAnsweredRef.current = false;
    if (i + 1 < TOTAL && i + 1 < start.questions.length) {
      setI(i + 1);
    } else {
      onDone(await finishDuel(start.duelId));
    }
  }

  if (!q) {
    return (
      <div style={fill}>
        <div style={{ margin: "auto", textAlign: "center", padding: 24 }}>
          <p style={{ opacity: 0.6 }}>{t(lang, "no_question")}</p>
        </div>
      </div>
    );
  }

  const answered = feedback !== null;
  // Real duel'да raqib holati noma'lum — foydalanuvchi o'z sur'atида davom etadi.
  const bothDone = isReal ? answered : answered && foeAnswered;

  // Pip qatorlari (5 raund). [O1] Raqib TO'G'RI/XATO natijasi jonli ko'rsatilmaydi —
  // client (bot ham, real ham) buni bilmaydi; server yakunда ochadi. Raqib "javob
  // berdi" holati "neutral" pip bilan halol ko'rsatiladi (win/lose emas).
  const youPips: PipState[] = [];
  const foePips: PipState[] = [];
  for (let r = 0; r < TOTAL; r++) {
    if (r < rounds.length) {
      youPips.push(rounds[r].you ? "win" : "lose");
      // O'tган raundlarda raqib "javob berdi" (neutral) yoki noma'lum (empty).
      foePips.push(rounds[r].foe === null && isReal ? "empty" : "neutral");
    } else if (r === i) {
      youPips.push(answered ? (feedback ? "win" : "lose") : "empty");
      foePips.push(foeAnswered ? "neutral" : "empty");
    } else {
      youPips.push("empty");
      foePips.push("empty");
    }
  }

  const renderPips = (pips: PipState[], align: "flex-start" | "flex-end") => (
    <div
      style={{ display: "flex", gap: 4, marginTop: 9, alignItems: "center", justifyContent: align }}
    >
      {pips.map((st, idx) => {
        const cur = idx === i;
        const size = cur ? 11 : 8;
        return (
          <span
            key={idx}
            style={{
              width: size,
              height: size,
              flex: "none",
              borderRadius: 999,
              background: pipColor(st),
              ...(cur && st === "empty"
                ? {
                    boxShadow: `0 0 0 2px rgba(139,92,246,.55)`,
                    animation: "mpPulse 1.2s infinite",
                  }
                : {}),
            }}
          />
        );
      })}
    </div>
  );

  // [O6] Raqib holati: bot uchun dekorativ vaqtdan, real duel uchun serverdan
  // ("duel_opponent_answered"). Ball emas — faqat "javob berdi/kutmoqda" (halol).
  let foeStatus = "";
  let foeStatusShow = false;
  if (foeAnswered) {
    foeStatus = `✓ ${foe.name.split(" ")[0]} ${t(lang, "duel_answered")}`;
    foeStatusShow = true;
  } else if (answered && !foeAnswered) {
    foeStatus = `⏳ ${t(lang, "duel_foe_answering")}`;
    foeStatusShow = true;
  }

  return (
    <div style={fill}>
      {/* [P11] Screen-reader uchun jonli e'lon — javob natijasi + ball (vizual
          feedback ko'zga ko'rinadi, bu esa ekran o'quvchiga eshitiladi). */}
      <div
        role="status"
        aria-live="polite"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clip: "rect(0,0,0,0)",
          whiteSpace: "nowrap",
        }}
      >
        {feedback !== null
          ? `${feedback ? t(lang, "correct") : t(lang, "wrong")} · ${t(lang, "duel_siz")} ${score}`
          : ""}
      </div>
      {/* [P10] Uzilish banneri — auto-reconnect ishlayotganini halol bildiradi */}
      {disconnected && (
        <div
          role="alert"
          style={{
            flex: "none",
            background: "#f59e0b",
            color: "#fff",
            fontSize: 12,
            fontWeight: 700,
            textAlign: "center",
            padding: "7px 12px",
          }}
        >
          {t(lang, "duel_reconnecting")}
        </div>
      )}
      {/* [P19] Server socket xatosi — generic i18n (uz server-message emas) */}
      {errFlash && !disconnected && (
        <div
          role="alert"
          style={{
            flex: "none",
            background: "#ef4444",
            color: "#fff",
            fontSize: 12,
            fontWeight: 700,
            textAlign: "center",
            padding: "7px 12px",
          }}
        >
          {t(lang, "duel_action_err")}
        </div>
      )}
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 40px" }}>
          {/* Siz vs Raqib sarlavhasi */}
          <div style={{ display: "flex", alignItems: "stretch", gap: 9, marginBottom: 12 }}>
            {/* Siz */}
            <div
              style={{
                flex: 1,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: "11px 10px",
                boxShadow: "var(--shadow)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div
                  style={{
                    width: 30,
                    height: 30,
                    flex: "none",
                    borderRadius: "50%",
                    background: "#2AABEE",
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 11,
                    fontWeight: 800,
                  }}
                >
                  {t(lang, "duel_siz")}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 10.5, color: "var(--muted)" }}>{t(lang, "duel_siz")}</div>
                  <div
                    style={{ fontSize: 19, fontWeight: 850, color: "var(--brand)", lineHeight: 1 }}
                  >
                    {score}
                  </div>
                </div>
                {answered && gain > 0 && (
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      color: "#22c55e",
                      animation: "mpPop .4s ease both",
                    }}
                  >
                    +{gain.toFixed(1)}
                  </span>
                )}
              </div>
              {renderPips(youPips, "flex-start")}
            </div>

            {/* Qilich */}
            <div style={{ display: "grid", placeItems: "center" }}>
              <Icon name="duel" color="var(--muted)" size={16} />
            </div>

            {/* Raqib */}
            <div
              style={{
                flex: 1,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: "11px 10px",
                boxShadow: "var(--shadow)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0, textAlign: "right" }}>
                  <div
                    style={{
                      fontSize: 10.5,
                      color: "var(--muted)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {foe.name}
                  </div>
                  {/* [O1] Raqib jonli ballи HECH QACHON ko'rsatilmaydi (bot ham, real ham) —
                      ilgari bot uchun Math.random soxta ball edi va yakuniy natija bilan zid
                      kelardi. Yakunда (DuelResult) server real ballни ochadi. */}
                  <div style={{ fontSize: 19, fontWeight: 850, color: "#8b5cf6", lineHeight: 1 }}>
                    —
                  </div>
                </div>
                <div
                  style={{
                    width: 30,
                    height: 30,
                    flex: "none",
                    borderRadius: "50%",
                    background: foe.av,
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 11,
                    fontWeight: 800,
                  }}
                >
                  {foe.ini}
                </div>
              </div>
              {renderPips(foePips, "flex-end")}
            </div>
          </div>

          {/* Raund + taymer — [P15] alohida memo-komponent (DuelPlay'ni har 100ms
              qayta chizmaydi) */}
          <TimerBar i={i} active={!answered} lang={lang} />

          {/* Savol */}
          <div style={{ fontSize: 17, fontWeight: 750, lineHeight: 1.35, marginBottom: 14 }}>
            <MathText text={q.content} />
          </div>

          {/* Variantlar */}
          {q.options.map((o) => {
            let bg = "var(--surface)";
            let bd = "var(--border)";
            let cl = "var(--text)";
            let op = 1;
            let mark = "";
            const chosen = isMulti ? pickedSet.includes(o.id) : o.id === picked;
            if (isMulti && !answered) {
              mark = chosen ? "☑" : "☐";
              if (chosen) bd = "var(--live)";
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
                op = 0.55;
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

          {isMulti && !answered && (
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
                marginTop: 4,
                opacity: busy || pickedSet.length === 0 ? 0.5 : 1,
                cursor: busy || pickedSet.length === 0 ? "default" : "pointer",
              }}
            >
              {t(lang, "live_submit_multi")}
            </button>
          )}

          {/* Raqib holati */}
          {foeStatusShow && (
            <div
              style={{ textAlign: "center", fontSize: 12.5, color: "var(--muted)", marginTop: 6 }}
            >
              {foeStatus}
            </div>
          )}

          {/* Keyingi / Yakunlash */}
          {/* [P8] Javob berilgandan keyin to'g'ri javob izohi (o'rganish qatlami) */}
          {answered && explanation && (
            <div
              style={{
                marginTop: 12,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 13,
                padding: "12px 13px",
                display: "flex",
                gap: 9,
                alignItems: "flex-start",
                boxShadow: "var(--shadow)",
              }}
            >
              <span style={{ fontSize: 15, flex: "none" }}>💡</span>
              <span style={{ flex: 1, fontSize: 12.5, color: "var(--text)", lineHeight: 1.5 }}>
                <MathText text={explanation} />
              </span>
            </div>
          )}
          {bothDone && (
            <button
              onClick={() => void next()}
              style={{
                width: "100%",
                marginTop: 10,
                border: "none",
                borderRadius: 13,
                background: "linear-gradient(120deg,#ec4899,#8b5cf6)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 15,
                padding: 14,
                cursor: "pointer",
                boxShadow: "0 8px 20px rgba(139,92,246,.32)",
              }}
            >
              {i + 1 < TOTAL && i + 1 < start.questions.length
                ? t(lang, "next")
                : t(lang, "finish")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
