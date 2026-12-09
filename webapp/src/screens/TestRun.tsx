import { useEffect, useMemo, useRef, useState } from "react";
import { MathText } from "../MathText";
import { isPracticeKind } from "@malakapro/shared";
import type { CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { mm, softColor } from "../theme";
import {
  haptic,
  setClosingConfirmation,
  setFullscreen,
  supportsFullscreen,
  setOrientationLock,
} from "../telegram";
import { useBottomButton } from "../useBottomButton";
import { kv } from "../appStorage";
import {
  saveAttemptState,
  loadAttemptState,
  clearAttemptState,
  pruneStaleAttemptStates,
} from "../storage";
import { submitAnswer, finishAttempt } from "../api";
import type { AttemptStart, FinishResult, Option } from "../types";

/**
 * Test runner (exam) — .dc.html spec `isRun` (553-584 + footer 2384-2413) 1:1.
 * ABCD lettered options, immediate reveal (server-scored submitAnswer),
 * progress bar (#2AABEE→#6366f1), timer (mm(), mpFlame < 60s), question nav grid,
 * prev/next/finish + finish-confirm modal, feedback banner (mpRise) + haptic.
 *
 * Drop-in almashtiruv: App.tsx eski inline `TestRunner` bilan bir xil props.
 * Server-side halollik: is_correct faqat submitAnswer javobidan olinadi —
 * mijoz to'g'ri javobni oldindan bilmaydi (shu bois xato tanlovda faqat
 * tanlangan variant qizil bo'yaladi, to'g'ri variant oshkor qilinmaydi).
 */

interface Answer {
  picked: string;
  /** [T13] CBT'da null — yakungacha yashirin */
  ok: boolean | null;
  /** [T10] mashq rejimida server qaytargan izoh */
  expl?: string | null;
}

const LETTERS = "ABCDEFGH";

function sortedOptions(opts: Option[]): Option[] {
  return [...opts].sort((a, b) => a.order - b.order);
}

export function TestRun({
  lang,
  attempt,
  onDone,
}: {
  lang: Lang;
  attempt: AttemptStart;
  onDone: (r: FinishResult) => void;
}) {
  const questions = attempt.questions;
  const total = questions.length;
  // [T2] Resume: oldin berilgan javoblar tiklanadi, kursor birinchi javobsiz savolda
  const initialAnswers = useMemo(() => {
    const arr: (Answer | undefined)[] = new Array(total).fill(undefined);
    for (const a of attempt.answers ?? []) {
      const idx = questions.findIndex((qq) => qq.id === a.questionId);
      if (idx >= 0) arr[idx] = { picked: a.optionId, ok: a.isCorrect };
    }
    return arr;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [attempt.attemptId]);
  const [i, setI] = useState(() => {
    const first = initialAnswers.findIndex((a) => a == null);
    return first >= 0 ? first : 0;
  });
  const [answers, setAnswers] = useState<(Answer | undefined)[]>(initialAnswers);
  const [busy, setBusy] = useState(false);
  const [finishModal, setFinishModal] = useState(false);
  const [finishing, setFinishing] = useState(false);
  // [T5] Tarmoq xatosi banneri: "submit" — javob ketmadi, "finish" — yakunlab bo'lmadi
  const [netErr, setNetErr] = useState<null | "submit" | "finish">(null);
  // [T13] CBT rejim: to'g'rilik yakungacha yashirin, javob o'zgartiriladi, palitra neytral
  const reveal = attempt.revealAnswers !== false;
  const isPracticeRun = isPracticeKind(attempt.kind);
  // [T35] kombo — faqat mashq rejimlarida
  const [combo, setCombo] = useState(0);
  // [T21] belgilangan savollar (flag) — client-side imtihon strategiyasi.
  // [PAST] resume/reload'da yo'qolmasin: attemptId kaliti bilan localStorage.
  const flagKey = `mp_flags_${attempt.attemptId}`;
  const elimKey = `mp_elim_${attempt.attemptId}`;
  const [flags, setFlags] = useState<Set<number>>(() => {
    try {
      const raw = localStorage.getItem(flagKey);
      return raw ? new Set(JSON.parse(raw) as number[]) : new Set();
    } catch {
      return new Set();
    }
  });
  // [T23] taymer yashirish + 5 daqiqa ogohlantirish
  const [timerHidden, setTimerHidden] = useState(false);
  const [warn5, setWarn5] = useState(false);
  const warnedRef = useRef({ w5: false, w60: false });
  // [T25] variant eliminator (long-press strikethrough) — savol indeksi bo'yicha
  const [elim, setElim] = useState<Record<number, Set<string>>>(() => {
    try {
      const raw = localStorage.getItem(elimKey);
      if (!raw) return {};
      const obj = JSON.parse(raw) as Record<string, string[]>;
      return Object.fromEntries(Object.entries(obj).map(([k, v]) => [Number(k), new Set(v)]));
    } catch {
      return {};
    }
  });
  const holdRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; fired: boolean }>({
    timer: null,
    fired: false,
  });
  // [T27] bir martalik interfeys yo'rig'i
  const [showTut, setShowTut] = useState<boolean>(() => {
    try {
      return localStorage.getItem("mp_run_tut") !== "1";
    } catch {
      return false;
    }
  });
  // [T3] Taymer server deadline'idan hisoblanadi (dekrement emas — background'da
  // setTimeout throttle drift bermasin). serverNow bilan client soati korreksiyalanadi.
  const deadlineMs = useMemo(() => {
    if (attempt.deadlineAt) return Date.parse(attempt.deadlineAt);
    return attempt.timeLimit > 0
      ? Date.parse(attempt.startedAt) + attempt.timeLimit * 60_000
      : null;
  }, [attempt]);
  const skewRef = useRef(attempt.serverNow ? Date.parse(attempt.serverNow) - Date.now() : 0);
  const remaining = () =>
    deadlineMs == null
      ? 0
      : Math.max(0, Math.floor((deadlineMs - (Date.now() + skewRef.current)) / 1000));
  const hasTimer = deadlineMs != null;
  const [timeLeft, setTimeLeft] = useState(hasTimer ? remaining() : 0);

  const q = questions[i];
  const options = useMemo(() => (q ? sortedOptions(q.options) : []), [q]);
  const rec = answers[i];
  const revealed = !!rec;
  const isLast = i + 1 >= total;
  const answeredCount = answers.filter((a) => a != null).length;

  // [PAST] flag/eliminator holatini saqlab boramiz
  useEffect(() => {
    try {
      localStorage.setItem(flagKey, JSON.stringify([...flags]));
    } catch {
      /* xotira yo'q */
    }
  }, [flags, flagKey]);
  useEffect(() => {
    try {
      const plain = Object.fromEntries(Object.entries(elim).map(([k, v]) => [k, [...v]]));
      localStorage.setItem(elimKey, JSON.stringify(plain));
    } catch {
      /* xotira yo'q */
    }
  }, [elim, elimKey]);

  // [CloudStorage] Urinish holati (kursor, belgilar, yuborilmagan tanlov, taymer) — qurilmalar
  // orasida davom etish uchun. Javoblar/ball bu yerda EMAS: server haqiqat manbai
  // (`attempt.answers` yuqorida tiklanadi). Saqlangan holat faqat UI uchun va tekshiriladi.
  const touchedRef = useRef(false); // foydalanuvchi allaqachon harakat qilgan bo'lsa — eski holat ustidan yozmaymiz
  const [draftPick, setDraftPick] = useState<{ q: number; o: string } | null>(null);
  const draftPickRef = useRef(draftPick);
  draftPickRef.current = draftPick;
  useEffect(() => {
    let alive = true;
    void pruneStaleAttemptStates(kv, attempt.attemptId);
    void loadAttemptState(kv, { attemptId: attempt.attemptId, total, now: Date.now() }).then(
      (st) => {
        if (!alive || !st) return;
        setFlags((prev) => new Set([...prev, ...st.fl]));
        if (st.dr && initialAnswers[st.dr.q] == null) setDraftPick(st.dr);
        if (!touchedRef.current && st.i !== i) setI(st.i);
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [attempt.attemptId]);

  const finishedRef = useRef(false);
  const persistRef = useRef<() => void>(() => {});
  persistRef.current = () => {
    if (finishedRef.current) return;
    void saveAttemptState(kv, {
      v: 1,
      aid: attempt.attemptId,
      i,
      fl: [...flags],
      dr: draftPickRef.current ?? undefined,
      rem: hasTimer ? remaining() : undefined,
      t: Date.now(),
    });
  };
  useEffect(() => {
    const id = setTimeout(() => persistRef.current(), 700);
    return () => clearTimeout(id);
  }, [i, flags, draftPick]);
  useEffect(() => {
    // fon rejimiga o'tganda (ilova yopilishi/qurilma almashishi oldidan) darhol saqlaymiz
    const flush = () => {
      if (document.visibilityState === "hidden") persistRef.current();
    };
    document.addEventListener("visibilitychange", flush);
    return () => document.removeEventListener("visibilitychange", flush);
  }, []);

  // [PAST] Savol almashganda skroll yuqoriga qaytadi (uzun→qisqa savol o'rtadan ochilmasin)
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [i]);

  const finishRef = useRef(onDone);
  finishRef.current = onDone;

  // [T4] Aktiv urinish paytida: yopishdan oldin tasdiq + Telegram Back → finish modal
  // [T13] CBT'da qo'shimcha: fullscreen + orientatsiya qulfi (real imtihon muhiti)
  useEffect(() => {
    setClosingConfirmation(true);
    if (!reveal) {
      if (supportsFullscreen()) setFullscreen(true);
      setOrientationLock(true);
    }
    const onBack = () => {
      haptic("light");
      setFinishModal((open) => !open);
    };
    window.addEventListener("mp:test-back", onBack);
    return () => {
      setClosingConfirmation(false);
      if (!reveal) {
        if (supportsFullscreen()) setFullscreen(false);
        setOrientationLock(false);
      }
      window.removeEventListener("mp:test-back", onBack);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, []);

  // [T3] Countdown — har soniya va visibility qaytganda deadline'dan QAYTA hisoblanadi;
  // 0 ga yetganda avto-yakunlash.
  useEffect(() => {
    if (!hasTimer) return;
    if (timeLeft <= 0) {
      void doFinish();
      return;
    }
    const id = setInterval(() => setTimeLeft(remaining()), 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") setTimeLeft(remaining());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [timeLeft <= 0, hasTimer]);

  // [T23/T26] Chegaralarda MAJBURIY ogohlantirish (taymer yashirilgan bo'lsa ham)
  useEffect(() => {
    if (!hasTimer || timeLeft <= 0) return;
    if (timeLeft <= 300 && !warnedRef.current.w5) {
      warnedRef.current.w5 = true;
      setWarn5(true);
      haptic("warning");
    }
    if (timeLeft <= 60 && !warnedRef.current.w60) {
      warnedRef.current.w60 = true;
      haptic("warning");
    }
  }, [timeLeft, hasTimer]);

  // [PAST] Banner o'z-o'zidan yopilishi ALOHIDA effektda: ilgari u `timeLeft`
  // deps'iga bog'liq bo'lib, har soniya cleanup timeout'ni bekor qilardi va
  // banner hech qachon yopilmasdi.
  useEffect(() => {
    if (!warn5) return;
    const id = setTimeout(() => setWarn5(false), 6000);
    return () => clearTimeout(id);
  }, [warn5]);

  async function pick(optId: string) {
    // [T13] CBT'da javobni O'ZGARTIRISH mumkin — faqat reveal rejimida qulflanadi
    if (busy || (reveal && revealed)) return;
    if (!reveal && rec?.picked === optId) return; // o'sha variant — qayta yubormaymiz
    setBusy(true);
    setNetErr(null);
    touchedRef.current = true;
    setDraftPick({ q: i, o: optId });
    try {
      const res = await submitAnswer(attempt.attemptId, q.id, optId, lang);
      setDraftPick(null); // server qabul qildi — qoralama kerak emas
      // [T1] Server deadline'i o'tgan — javob qabul qilinmadi, natijaga o'tamiz
      if (res.expired) {
        void doFinish();
        return;
      }
      setAnswers((prev) => {
        const next = [...prev];
        next[i] = { picked: optId, ok: res.isCorrect, expl: res.explanation ?? null };
        return next;
      });
      if (reveal) {
        haptic(res.isCorrect ? "success" : "error");
        // [T35] kombo — faqat mashqda ko'rsatiladi, lekin hisob har doim
        setCombo((c) => (res.isCorrect ? c + 1 : 0));
      } else {
        haptic("selection"); // [T26/T13] neytral qabul signali
      }
    } catch {
      // [T5] Javob YOZILMADI — foydalanuvchi qayta bosishi mumkin (holat o'zgarmadi)
      setNetErr("submit");
      haptic("warning");
    } finally {
      setBusy(false);
    }
  }

  // [T25] Long-press: variantni chizib qo'yish (eliminator). Tap odatdagidek javob beradi.
  function startHold(optId: string) {
    holdRef.current.fired = false;
    holdRef.current.timer = setTimeout(() => {
      holdRef.current.fired = true;
      setElim((prev) => {
        const cur = new Set(prev[i] ?? []);
        if (cur.has(optId)) cur.delete(optId);
        else cur.add(optId);
        haptic("light");
        return { ...prev, [i]: cur };
      });
    }, 480);
  }
  function endHold() {
    if (holdRef.current.timer) clearTimeout(holdRef.current.timer);
    holdRef.current.timer = null;
  }

  // [T21] Joriy savolni belgilash/bekor qilish
  function toggleFlag() {
    haptic("light");
    setFlags((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  async function doFinish() {
    if (finishing) return;
    setFinishing(true);
    setNetErr(null);
    try {
      const r = await finishAttempt(attempt.attemptId);
      finishedRef.current = true;
      void clearAttemptState(kv, attempt.attemptId);
      try {
        localStorage.removeItem(flagKey);
        localStorage.removeItem(elimKey);
      } catch {
        /* xotira yo'q */
      }
      setFinishModal(false);
      finishRef.current(r);
    } catch {
      // [T5] Yakunlab bo'lmadi — urinish serverda ochiq qoladi, retry taklif qilamiz
      setNetErr("finish");
      haptic("warning");
    } finally {
      setFinishing(false);
    }
  }

  function onPrimary() {
    if (isLast) {
      haptic("medium"); // [T26]
      setFinishModal(true);
    } else {
      setI((n) => Math.min(total - 1, n + 1));
    }
  }

  const low = hasTimer && timeLeft < 60;

  // Foydalanuvchi qo'lda navigatsiya qilgach, kechikib kelgan saqlangan kursor uni sakratib yubormasin
  const firstI = useRef(i);
  useEffect(() => {
    if (i !== firstI.current) touchedRef.current = true;
  }, [i]);

  // [BottomButton] Asosiy amal Telegram'ning pastki tugmasida (qo'llab-quvvatlansa); aks holda
  // sahifa ichidagi tugma ko'rinadi — ikkalasi HECH QACHON birga emas. Yakunlash modali ochiq
  // bo'lsa tugma modalning tasdiq amalini bajaradi.
  const nativePrimary = useBottomButton({
    text: finishModal ? t(lang, "fin_do") : isLast ? t(lang, "do_finish") : t(lang, "next_q"),
    visible: !showTut,
    enabled: !finishing && (finishModal || !busy),
    progress: finishing,
    onClick: () => {
      if (finishModal) void doFinish();
      else onPrimary();
    },
  });

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--canvas)",
        color: "var(--text)",
        fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
      }}
    >
      <div
        ref={scrollRef}
        className="noscroll"
        style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}
      >
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 160px" }}>
          {/* Sarlavha + taymer */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              margin: "4px 0 8px",
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 800,
                  color: "var(--text)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {attempt.title}
              </div>
              <div style={{ fontSize: 11.5, color: "var(--muted)", fontWeight: 600, marginTop: 1 }}>
                {i + 1} / {total} {t(lang, "savol")}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
              {/* [T21] Savolni belgilash */}
              <button
                onClick={toggleFlag}
                aria-label={t(lang, "flag_word")}
                style={{
                  width: 30,
                  height: 30,
                  border: "none",
                  borderRadius: 9,
                  background: flags.has(i) ? "rgba(245,158,11,.16)" : "var(--surface-2)",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                }}
              >
                <Icon name="star" color={flags.has(i) ? "#f59e0b" : "var(--muted)"} size={15} />
              </button>
              {hasTimer && (
                <div
                  onClick={() => setTimerHidden((h) => !h)}
                  role="button"
                  aria-label={t(lang, "timer_label")}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 5,
                    fontSize: 12.5,
                    fontWeight: 800,
                    padding: "5px 11px",
                    borderRadius: 999,
                    background: low ? "var(--wrong-bg)" : "var(--surface-2)",
                    color: low ? "var(--live)" : "var(--muted)",
                    animation: low && !timerHidden ? "mpFlame 1s infinite" : undefined,
                    cursor: "pointer",
                  }}
                >
                  {/* [T23] Taymerni yashirish — anksiyete nazorati; chegara ogohlantirishlari baribir chiqadi */}
                  <Icon
                    name={timerHidden ? "eyeOff" : "clock"}
                    color={low ? "var(--live)" : "var(--muted)"}
                    size={13}
                  />
                  {!timerHidden && mm(timeLeft)}
                </div>
              )}
            </div>
          </div>

          {/* Progress bar */}
          <div
            style={{
              height: 8,
              borderRadius: 999,
              background: "var(--surface-2)",
              overflow: "hidden",
              marginBottom: 18,
            }}
          >
            <div
              style={{
                height: "100%",
                // [T24] Progress = javob berilganlar (pozitsiya emas — 10-savolga sakrash "to'ldi" degani emas)
                width: `${total > 0 ? Math.round((answeredCount / total) * 100) : 0}%`,
                borderRadius: 999,
                background: "linear-gradient(90deg,#2AABEE,#6366f1)",
                transition: "width .3s ease",
              }}
            />
          </div>

          {/* [T23] 5 daqiqa ogohlantirishi */}
          {warn5 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                padding: "10px 13px",
                borderRadius: 12,
                background: "rgba(245,158,11,.14)",
                border: "1px solid rgba(245,158,11,.4)",
                color: "#b45309",
                fontSize: 12.5,
                fontWeight: 800,
                marginBottom: 12,
                animation: "mpRise .25s ease both",
              }}
            >
              <Icon name="clock" color="#f59e0b" size={16} /> {t(lang, "timer_5min")}
            </div>
          )}

          {/* Savol */}
          <div
            key={i}
            style={{
              fontSize: 19,
              fontWeight: 750,
              lineHeight: 1.4,
              marginBottom: 18,
              animation: "mpRise .3s ease both",
            }}
          >
            <MathText text={q?.content} />
          </div>

          {/* Variantlar */}
          {options.map((o, idx) => {
            const picked = rec?.picked === o.id;
            const eliminated = elim[i]?.has(o.id) ?? false; // [T25]
            let bg = "var(--surface)";
            let bd = "var(--border)";
            let cl = "var(--text)";
            let op = 1;
            let lb = "var(--surface-2)";
            let lc = "var(--muted)";
            let mark = "";
            if (reveal && revealed) {
              if (picked) {
                if (rec!.ok) {
                  bg = "var(--correct-bg)";
                  bd = "var(--green)";
                  cl = "var(--green-d)";
                  lb = "var(--green)";
                  lc = "#fff";
                  mark = "✓";
                } else {
                  bg = "var(--wrong-bg)";
                  bd = "var(--live)";
                  cl = "var(--live)";
                  lb = "var(--live)";
                  lc = "#fff";
                  mark = "✗";
                }
              } else {
                op = 0.5;
              }
            } else if (picked) {
              // [T13] CBT'da ham, reveal'gacha ham — neytral brand belgilash
              bg = softColor("#2AABEE", 0.1);
              bd = "var(--brand)";
              lb = "var(--brand)";
              lc = "#fff";
              if (!reveal) mark = "●";
            }
            // [CloudStorage] yuborilmagan (tarmoq xatosi/qurilma almashishi) tanlov — brand chegara, ball EMAS
            if (!picked && !revealed && draftPick && draftPick.q === i && draftPick.o === o.id)
              bd = "var(--brand)";
            if (eliminated && !picked) op = 0.42;
            const locked = reveal && revealed;
            const style: CSSProperties = {
              width: "100%",
              display: "flex",
              alignItems: "center",
              gap: 11,
              background: bg,
              border: `1.5px solid ${bd}`,
              color: cl,
              opacity: op,
              borderRadius: 14,
              padding: 13,
              marginBottom: 9,
              cursor: locked ? "default" : "pointer",
              boxShadow: "var(--shadow)",
              transition: "all .15s ease",
            };
            return (
              <button
                key={o.id}
                onClick={() => {
                  // [T25] long-press yonib bo'lgan bo'lsa click bosilmasin
                  if (holdRef.current.fired) {
                    holdRef.current.fired = false;
                    return;
                  }
                  if (eliminated) {
                    // chizilgan variantga tap — avval chizishni olib tashlaydi (bexosdan javob emas)
                    setElim((prev) => {
                      const cur = new Set(prev[i] ?? []);
                      cur.delete(o.id);
                      return { ...prev, [i]: cur };
                    });
                    return;
                  }
                  void pick(o.id);
                }}
                onPointerDown={() => !locked && startHold(o.id)}
                onPointerUp={endHold}
                onPointerLeave={endHold}
                onContextMenu={(e) => e.preventDefault()}
                disabled={busy || locked}
                aria-pressed={picked}
                aria-label={`${LETTERS[idx] ?? idx + 1}. ${o.text}`}
                style={style}
              >
                <span
                  style={{
                    width: 26,
                    height: 26,
                    flex: "none",
                    borderRadius: 8,
                    background: lb,
                    color: lc,
                    display: "grid",
                    placeItems: "center",
                    fontWeight: 800,
                    fontSize: 13,
                  }}
                >
                  {LETTERS[idx] ?? idx + 1}
                </span>
                <span
                  style={{
                    flex: 1,
                    textAlign: "left",
                    fontSize: 14.5,
                    lineHeight: 1.4,
                    textDecoration: eliminated ? "line-through" : "none",
                  }}
                >
                  <MathText text={o.text} />
                </span>
                <span style={{ fontSize: 17, flex: "none", fontWeight: 800 }}>{mark}</span>
              </button>
            );
          })}

          {/* [T13] CBT: javob qabul qilindi — neytral tasdiq */}
          {!reveal && revealed && (
            <div
              style={{
                marginTop: 2,
                fontSize: 12,
                color: "var(--muted)",
                fontWeight: 600,
                textAlign: "center",
              }}
            >
              {t(lang, "cbt_saved")}
            </div>
          )}

          {/* [T5] Tarmoq xatosi banneri — javob yo'qolgani halol aytiladi */}
          {netErr && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                marginTop: 6,
                padding: 12,
                borderRadius: 14,
                background: "var(--wrong-bg)",
                color: "var(--live)",
                animation: "mpRise .25s ease both",
              }}
            >
              <Icon name="xCircle" color="#ef4444" size={20} />
              <div style={{ flex: 1, fontSize: 12.5, fontWeight: 700, lineHeight: 1.4 }}>
                {t(lang, netErr === "submit" ? "run_submit_err" : "run_finish_err")}
              </div>
              {netErr === "finish" && (
                <button
                  onClick={() => void doFinish()}
                  disabled={finishing}
                  style={{
                    flex: "none",
                    border: "none",
                    borderRadius: 10,
                    background: "var(--live)",
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: 12,
                    padding: "8px 12px",
                    cursor: "pointer",
                  }}
                >
                  {t(lang, "err_retry")}
                </button>
              )}
            </div>
          )}

          {/* [T35] Kombo — faqat mashq rejimlarida, 3+ ketma-ket */}
          {reveal && isPracticeRun && combo >= 3 && revealed && rec!.ok && (
            <div
              style={{
                marginTop: 6,
                textAlign: "center",
                fontSize: 12.5,
                fontWeight: 800,
                color: "#f59e0b",
                animation: "mpPop .3s ease both",
              }}
            >
              🔥 {t(lang, "combo_word", { n: String(combo) })}
            </div>
          )}

          {/* Fikr-mulohaza banneri */}
          {reveal && revealed && (
            <div
              role="status"
              aria-live="polite"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 11,
                marginTop: 6,
                padding: 13,
                borderRadius: 14,
                background: rec!.ok ? "var(--correct-bg)" : "var(--wrong-bg)",
                color: rec!.ok ? "var(--green-d)" : "var(--live)",
                animation: "mpRise .25s ease both",
              }}
            >
              <Icon
                name={rec!.ok ? "checkCircle" : "xCircle"}
                color={rec!.ok ? "#16a34a" : "#ef4444"}
                size={22}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: 14.5 }}>
                  {rec!.ok ? t(lang, "correct") : t(lang, "wrong")}
                </div>
              </div>
            </div>
          )}

          {/* [T10] Izoh — mashq rejimida server darhol qaytaradi (bo'lsa) */}
          {reveal && revealed && rec!.expl && (
            <div
              style={{
                marginTop: 8,
                padding: 13,
                borderRadius: 14,
                background: "var(--surface-2)",
                border: "1px solid var(--border)",
                animation: "mpRise .3s ease both",
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  color: "var(--brand)",
                  textTransform: "uppercase",
                  letterSpacing: ".04em",
                }}
              >
                💡 {t(lang, "expl_hdr")}
              </div>
              <div style={{ fontSize: 13, color: "var(--text)", lineHeight: 1.55, marginTop: 6 }}>
                <MathText text={rec!.expl} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Pastki panel: savol navigatsiyasi + prev/next/finish */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 5,
          background: "linear-gradient(to top,var(--surface) 72%,transparent)",
          // native tugma pastki zonani (safe-area bilan) o'zi band qiladi; fallback'da inset'ni hisobga olamiz
          padding: nativePrimary
            ? "8px 16px 10px"
            : "8px 16px calc(10px + var(--tg-safe-area-inset-bottom, env(safe-area-inset-bottom)))",
        }}
      >
        <div style={{ maxWidth: 640, margin: "0 auto" }}>
          {/* [PAST] 20+ savolda bir qatorli skroll ergonomik emas — o'raladigan grid */}
          <div
            className="noscroll"
            style={
              total > 20
                ? {
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 6,
                    maxHeight: 90,
                    overflowY: "auto",
                    padding: "4px 0 11px",
                  }
                : { display: "flex", gap: 7, overflowX: "auto", padding: "4px 0 11px" }
            }
          >
            {questions.map((_, n) => {
              const a = answers[n];
              const cur = n === i;
              let bg = "var(--surface-2)";
              let c = "var(--muted)";
              let bd = "transparent";
              if (a) {
                // [T13] CBT'da natija rangi YO'Q — javob berilgani neytral (brand) belgilanadi
                bg = reveal ? (a.ok ? "var(--green)" : "var(--live)") : "var(--brand)";
                c = "#fff";
              }
              // [T21] belgilangan savol — amber halqa (uchinchi holat)
              if (flags.has(n)) bd = "#f59e0b";
              if (cur) {
                bd = "var(--brand)";
                if (!a) {
                  bg = "var(--surface)";
                  c = "var(--brand)";
                }
              }
              return (
                <button
                  key={n}
                  onClick={() => setI(n)}
                  style={{
                    flex: "none",
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    background: bg,
                    color: c,
                    border: `2px solid ${bd}`,
                    fontWeight: 800,
                    fontSize: 13,
                    cursor: "pointer",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  {n + 1}
                </button>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: 9 }}>
            {i > 0 && (
              <button
                onClick={() => setI((n) => Math.max(0, n - 1))}
                style={{
                  flex: "none",
                  minWidth: 108,
                  border: "1.5px solid var(--border)",
                  borderRadius: 14,
                  background: "var(--surface)",
                  color: "var(--text)",
                  fontWeight: 700,
                  fontSize: 14.5,
                  padding: 14,
                  cursor: "pointer",
                }}
              >
                {t(lang, "prev_q")}
              </button>
            )}
            {!nativePrimary && (
              <button
                onClick={onPrimary}
                style={{
                  flex: 1,
                  border: "none",
                  borderRadius: 14,
                  background: isLast ? "#10b981" : "var(--brand)",
                  color: "#fff",
                  fontWeight: 800,
                  fontSize: 15,
                  padding: 14,
                  cursor: "pointer",
                  boxShadow: "0 8px 22px rgba(42,171,238,.26)",
                }}
              >
                {isLast ? t(lang, "do_finish") : t(lang, "next_q")}
              </button>
            )}
            {/* [PAST] Erta yakunlash — ilgari faqat Telegram BackButton orqali mumkin edi */}
            {!isLast && (
              <button
                onClick={() => {
                  haptic("medium");
                  setFinishModal(true);
                }}
                aria-label={t(lang, "do_finish")}
                style={{
                  flex: "none",
                  minWidth: 54,
                  border: "1.5px solid var(--border)",
                  borderRadius: 14,
                  background: "var(--surface)",
                  color: "var(--muted)",
                  fontWeight: 800,
                  fontSize: 13,
                  padding: 14,
                  cursor: "pointer",
                }}
              >
                ✓
              </button>
            )}
          </div>
        </div>
      </div>

      {/* [T27] Bir martalik interfeys yo'rig'i — faqat REAL mavjud elementlar */}
      {showTut && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 30,
            background: "rgba(0,0,0,.55)",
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
              color: "var(--text)",
            }}
          >
            <div style={{ fontSize: 17, fontWeight: 850, textAlign: "center" }}>
              {t(lang, "tut_title")}
            </div>
            {[
              { icon: "natijalar", txt: t(lang, "tut_palette") },
              { icon: "star", txt: t(lang, "tut_flag") },
              { icon: "clock", txt: t(lang, "tut_timer") },
            ].map((row) => (
              <div
                key={row.icon}
                style={{ display: "flex", gap: 11, alignItems: "flex-start", marginTop: 13 }}
              >
                <span
                  style={{
                    flex: "none",
                    width: 30,
                    height: 30,
                    borderRadius: 9,
                    background: "var(--surface-2)",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <Icon name={row.icon} color="var(--brand)" size={16} />
                </span>
                <span style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.5 }}>
                  {row.txt}
                </span>
              </div>
            ))}
            <button
              onClick={() => {
                try {
                  localStorage.setItem("mp_run_tut", "1");
                } catch {
                  /* xotira yo'q — keyingi safar yana chiqadi */
                }
                setShowTut(false);
              }}
              style={{
                width: "100%",
                marginTop: 18,
                border: "none",
                borderRadius: 14,
                background: "var(--brand)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 14.5,
                padding: 13,
                cursor: "pointer",
              }}
            >
              {t(lang, "tut_ok")}
            </button>
          </div>
        </div>
      )}

      {/* Yakunlash tasdig'i modali */}
      {finishModal && (
        <div
          onClick={() => setFinishModal(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 20,
            background: "rgba(0,0,0,.5)",
            display: "grid",
            placeItems: "center",
            padding: 24,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 340,
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 22,
              padding: 22,
              boxShadow: "0 24px 60px rgba(0,0,0,.35)",
              animation: "mpPop .3s ease both",
            }}
          >
            <div
              style={{ fontSize: 19, fontWeight: 850, color: "var(--text)", textAlign: "center" }}
            >
              {t(lang, "fin_title")}
            </div>
            <div style={{ fontSize: 13, color: "var(--muted)", textAlign: "center", marginTop: 5 }}>
              {t(lang, "fin_sub")}
            </div>
            <div style={{ display: "flex", gap: 11, margin: "18px 0 4px" }}>
              <div
                style={{
                  flex: 1,
                  textAlign: "center",
                  background: "var(--surface-2)",
                  borderRadius: 14,
                  padding: 13,
                }}
              >
                <div
                  style={{ fontSize: 24, fontWeight: 850, color: "var(--green)", lineHeight: 1 }}
                >
                  {answeredCount}
                </div>
                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                  {t(lang, "fin_answered")}
                </div>
              </div>
              <div
                style={{
                  flex: 1,
                  textAlign: "center",
                  background: "var(--surface-2)",
                  borderRadius: 14,
                  padding: 13,
                }}
              >
                <div style={{ fontSize: 24, fontWeight: 850, color: "var(--live)", lineHeight: 1 }}>
                  {total - answeredCount}
                </div>
                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                  {t(lang, "fin_unanswered")}
                </div>
              </div>
              {flags.size > 0 && (
                <div
                  style={{
                    flex: 1,
                    textAlign: "center",
                    background: "var(--surface-2)",
                    borderRadius: 14,
                    padding: 13,
                  }}
                >
                  <div style={{ fontSize: 24, fontWeight: 850, color: "#f59e0b", lineHeight: 1 }}>
                    {flags.size}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                    {t(lang, "fin_flagged")}
                  </div>
                </div>
              )}
            </div>
            {/* [T22] Javobsiz savolga bir tap'da sakrash */}
            {total - answeredCount > 0 && (
              <button
                onClick={() => {
                  const idx = answers.findIndex((a) => a == null);
                  if (idx >= 0) {
                    setI(idx);
                    setFinishModal(false);
                    haptic("light");
                  }
                }}
                style={{
                  width: "100%",
                  marginTop: 12,
                  border: "1.5px dashed var(--border)",
                  borderRadius: 12,
                  background: "transparent",
                  color: "var(--brand)",
                  fontWeight: 800,
                  fontSize: 13,
                  padding: 11,
                  cursor: "pointer",
                }}
              >
                → {t(lang, "fin_jump")}
              </button>
            )}
            {netErr === "finish" && (
              <div
                style={{
                  marginTop: 12,
                  fontSize: 12,
                  fontWeight: 700,
                  color: "var(--live)",
                  textAlign: "center",
                }}
              >
                {t(lang, "run_finish_err")}
              </div>
            )}
            {!nativePrimary && (
              <button
                onClick={() => void doFinish()}
                disabled={finishing}
                style={{
                  width: "100%",
                  marginTop: 14,
                  border: "none",
                  borderRadius: 14,
                  background: "var(--brand)",
                  color: "#fff",
                  fontWeight: 800,
                  fontSize: 15,
                  padding: 14,
                  cursor: "pointer",
                  opacity: finishing ? 0.7 : 1,
                }}
              >
                {t(lang, "fin_do")}
              </button>
            )}
            <button
              onClick={() => setFinishModal(false)}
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
              {t(lang, "fin_cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
