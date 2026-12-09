import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import { haptic } from "../telegram";
import { startLesson, completeLesson } from "../api";
import type {
  LessonDetail,
  LessonStep as Step,
  LessonLearnStep as LearnStep,
  LessonChoiceStep as ChoiceStep,
  LessonMatchStep as MatchStep,
  LessonOrderStep as OrderStep,
  LessonBlock as LearnBlock,
} from "../types";
import { courseAccent } from "./CourseList";
import { LessonResult } from "./LessonResult";

/**
 * Interaktiv dars pleyeri — .dc.html spec `vals_lesson` / `isLesson` (906-1061) 1:1.
 * Qadam nuqtalari + progress + 4 qadam turi renderer'i: learn (matn bloklari),
 * choice (variant→tekshir→oshkorlash→feedback), match (juftlash), order (tartiblash).
 *
 * [Faza 4a] Backend endi ixtiyoriy `lesson.steps` (LessonTranslation.stepsJson,
 * admin PATCH /admin/lessons/:id orqali yozadi) qaytarishi mumkin — bo'lsa 1:1
 * interaktiv render (barcha 4 renderer real ishlaydi). Bo'lmasa (hozircha aksar
 * darslar) — halol fallback: `body`'дан learn bloklar + "Yakunlash". Soxta test
 * kontenti O'YLAB TOPILMAYDI.
 *
 * Immersive full-screen (SimRun/SimIntro naqshi): o'zining fixed konteyneri.
 */

const GOOD = "#16a34a";
const BAD = "#ef4444";
const LETTERS = "ABCDEFGH";

/**
 * `lesson.body`'ни o'qiladigan learn bloklariga ajratadi (halol, faqat mavjud
 * matndan). Markdown-ish belgilar: `>` iqtibos, `#`/qisqa-sarlavha label,
 * `- ` ro'yxat cards, `N.` raqamli ro'yxat acc (akkordeon), qolgan matn p.
 */
function parseBody(body: string): LearnBlock[] {
  const clean = (body || "").replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  const groups = clean
    .split(/\n{2,}/)
    .map((g) => g.trim())
    .filter(Boolean);
  const blocks: LearnBlock[] = [];

  const splitTitle = (s: string): { title: string; sub: string } => {
    const m = s.match(/^(.*?)(?:\s+[—–]\s+|:\s+)(.+)$/);
    return m ? { title: m[1].trim(), sub: m[2].trim() } : { title: s.trim(), sub: "" };
  };

  for (const g of groups) {
    const lines = g
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    if (lines.every((l) => l.startsWith(">"))) {
      blocks.push({ type: "quote", text: lines.map((l) => l.replace(/^>\s?/, "")).join(" ") });
      continue;
    }
    if (lines.every((l) => /^[-*]\s+/.test(l))) {
      const items = lines.map((l) => splitTitle(l.replace(/^[-*]\s+/, "")));
      blocks.push({ type: "cards", items });
      continue;
    }
    if (lines.length > 1 && lines.every((l) => /^\d+[.)]\s+/.test(l))) {
      const items = lines.map((l) => {
        const n = (l.match(/^(\d+)/) || ["", ""])[1];
        const rest = l.replace(/^\d+[.)]\s+/, "");
        const { title, sub } = splitTitle(rest);
        return { n, title, body: sub || title };
      });
      blocks.push({ type: "acc", items });
      continue;
    }
    if (
      lines.length === 1 &&
      (/^#{1,6}\s+/.test(lines[0]) ||
        (lines[0].length <= 64 && (lines[0].endsWith(":") || lines[0] === lines[0].toUpperCase())))
    ) {
      blocks.push({ type: "label", text: lines[0].replace(/^#{1,6}\s+/, "").replace(/:$/, "") });
      continue;
    }
    blocks.push({ type: "p", text: lines.join(" ") });
  }
  return blocks;
}

/** Real lessondan qadamlar quriladi. Body faqat matn → yagona learn qadam. */
/** Server'dan kelgan qadamning shakli haqiqiy Step'ga mosligini tekshiradi
 * (admin qo'lda JSON yozgani uchun himoya — yaroqsiz bo'lsa halol fallback). */
function isValidStep(x: unknown): x is Step {
  if (!x || typeof x !== "object") return false;
  const s = x as Record<string, unknown>;
  if (s.k === "l") return Array.isArray(s.blocks);
  if (s.k === "c") return Array.isArray(s.opts) && typeof s.q === "string";
  if (s.k === "m")
    return (
      Array.isArray(s.left) && Array.isArray(s.right) && typeof s.ans === "object" && s.ans !== null
    );
  if (s.k === "o") return Array.isArray(s.items) && Array.isArray(s.ans);
  return false;
}

/** [Faza 4a] Server strukturaviy qadamlar bersa (real, admin-authored) 1:1 ishlatiladi;
 * bo'lmasa/yaroqsiz bo'lsa halol fallback — body'дан yagona learn qadam. */
function buildSteps(lesson: LessonDetail): Step[] {
  if (Array.isArray(lesson.steps) && lesson.steps.length > 0 && lesson.steps.every(isValidStep)) {
    return lesson.steps;
  }
  const blocks = parseBody(lesson.body);
  const learn: LearnStep = {
    k: "l",
    t: lesson.title,
    blocks: blocks.length ? blocks : [{ type: "p", text: lesson.body || "" }],
  };
  return [learn];
}

export function Lesson({
  lang,
  lesson,
  onBack,
}: {
  lang: Lang;
  lesson: LessonDetail;
  onBack: (courseId: string) => void;
}) {
  const accent = courseAccent(lesson.courseId);
  const soft = softColor(accent, 0.14);
  const [steps] = useState<Step[]>(() => buildSteps(lesson));
  const total = steps.length;

  const [phase, setPhase] = useState<"run" | "result">("run");
  const [lStep, setLStep] = useState(0);
  const [reveal, setReveal] = useState(false);
  const [lSel, setLSel] = useState<number | null>(null);
  const [mPairs, setMPairs] = useState<Record<number, string>>({});
  const [mSel, setMSel] = useState<number | null>(null);
  const [oPlaced, setOPlaced] = useState<string[]>([]);
  const [accOpen, setAccOpen] = useState<Record<string, boolean>>({});
  const [results, setResults] = useState<Record<number, boolean>>({});
  const [progressPct, setProgressPct] = useState<number>(lesson.progressPercent || 0);
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState(false); // [C4/P1] tugatishni saqlab bo'lmadi
  // [C4/P1] Dars ochilganda urinish boshlanadi (in_progress) — resume tirik bo'ladi.
  const attemptRef = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    void startLesson(lesson.id)
      .then((a) => {
        if (alive) attemptRef.current = a.attemptId;
      })
      .catch(() => {
        /* start bo'lmasa ham dars o'qish davom etadi; finish qayta urinadi */
      });
    return () => {
      alive = false;
    };
  }, [lesson.id]);

  const step = steps[lStep];

  function resetStepState() {
    setReveal(false);
    setLSel(null);
    setMSel(null);
    setMPairs({});
    setOPlaced([]);
  }

  async function finishLesson() {
    if (busy) return;
    setBusy(true);
    setSaveErr(false);
    try {
      // Mount'da boshlangan urinishни ishlatamiz; bo'lmasa qayta boshlaymiz.
      let attemptId = attemptRef.current;
      if (!attemptId) {
        const started = await startLesson(lesson.id);
        attemptId = started.attemptId;
        attemptRef.current = attemptId;
      }
      const done = await completeLesson(attemptId);
      setProgressPct(done.progressPercent || 100);
    } catch {
      // [C4/P1] Halol: tarmoq uzilishida SOXTA 100% ko'rsatmaymiz.
      setSaveErr(true);
    } finally {
      setBusy(false);
      setPhase("result");
    }
  }

  function next() {
    if (lStep + 1 >= total) {
      void finishLesson();
      return;
    }
    setLStep((s) => s + 1);
    resetStepState();
  }

  function record(ok: boolean) {
    setResults((r) => ({ ...r, [lStep]: ok }));
    setReveal(true);
    haptic(ok ? "success" : "error");
  }

  function restart() {
    setPhase("run");
    setLStep(0);
    resetStepState();
    setResults({});
    setAccOpen({});
  }

  // ─────────────── LESSON RESULT (inline, immersive) ───────────────
  if (phase === "result") {
    const qSteps = steps.map((s, i) => ({ s, i })).filter((x) => x.s.k !== "l");
    const total_q = qSteps.length;
    const correct = qSteps.filter((x) => results[x.i]).length;
    const learnCount = steps.filter((s) => s.k === "l").length;
    const rows = qSteps.map((x) => ({ ok: !!results[x.i] }));
    return (
      <LessonResult
        lang={lang}
        accent={accent}
        total={total_q}
        correct={correct}
        learnCount={learnCount}
        progressPercent={progressPct}
        rows={rows}
        onAgain={restart}
        onBack={() => onBack(lesson.courseId)}
        saveError={saveErr}
        onRetrySave={() => void finishLesson()}
      />
    );
  }

  // ─────────────── Qadam nuqtalari + progress ───────────────
  const dots = steps.map((_, idx) => (
    <span
      key={idx}
      style={{
        width: idx === lStep ? 20 : 7,
        height: 7,
        flex: "none",
        borderRadius: 999,
        background: idx <= lStep ? accent : "var(--surface-2)",
        transition: "all .3s ease",
      }}
    />
  ));
  // [C5/P8] Learn qadamda "reveal" hech qachon bo'lmaydi — qadam ochilishi = to'lgan
  // (aks holda yagona learn-darsda progress-bar butun davomida 0% qolardi).
  const stepSeen = reveal || step?.k === "l";
  const progWidth = Math.round(((lStep + (stepSeen ? 1 : 0)) / total) * 100);
  const nextLabel =
    lStep + 1 < total ? `${t(lang, "resume_lesson")} →` : `${t(lang, "do_finish")} →`;

  const ctaStyle: CSSProperties = {
    width: "100%",
    marginTop: 16,
    border: "none",
    borderRadius: 14,
    background: accent,
    color: "#fff",
    fontWeight: 800,
    fontSize: 15,
    padding: 15,
    cursor: "pointer",
    boxShadow: "0 8px 20px rgba(0,0,0,.14)",
  };

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 120px" }}>
          {/* Ortga */}
          <button
            onClick={() => onBack(lesson.courseId)}
            aria-label={t(lang, "back")}
            style={{
              width: 38,
              height: 38,
              border: "none",
              borderRadius: 12,
              background: "var(--surface)",
              color: "var(--text)",
              boxShadow: "var(--shadow)",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
              marginBottom: 12,
            }}
          >
            <Icon name="chevLeft" color="var(--text)" size={21} />
          </button>

          {/* Tag + nuqtalar */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                padding: "4px 10px",
                borderRadius: 999,
                background: "var(--surface-2)",
                color: "var(--muted)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                maxWidth: "52%",
              }}
            >
              {lesson.title}
            </span>
            <div
              style={{
                flex: 1,
                display: "flex",
                alignItems: "center",
                gap: 5,
                justifyContent: "flex-end",
                flexWrap: "wrap",
              }}
            >
              {dots}
            </div>
          </div>
          <div
            style={{
              height: 4,
              borderRadius: 999,
              background: "var(--surface-2)",
              overflow: "hidden",
              marginBottom: 16,
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${progWidth}%`,
                borderRadius: 999,
                background: accent,
                transition: "width .4s ease",
              }}
            />
          </div>

          {/* Qadam turi */}
          {step.k === "l" && renderLearn(step)}
          {step.k === "c" && renderChoice(step)}
          {step.k === "m" && renderMatch(step)}
          {step.k === "o" && renderOrder(step)}
        </div>
      </div>
    </div>
  );

  // ─────────────── LEARN ───────────────
  function renderLearn(st: LearnStep) {
    return (
      <>
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 18,
            padding: 18,
            boxShadow: "var(--shadow)",
            animation: "mpRise .3s ease both",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 10.5,
              fontWeight: 800,
              padding: "4px 10px",
              borderRadius: 999,
              background: softColor("#8b5cf6", 0.13),
              color: "#8b5cf6",
              marginBottom: 11,
            }}
          >
            <Icon name="bookOpen" color="#8b5cf6" size={12} />
            {t(lang, "lesson_learn")}
          </span>
          <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.25, marginBottom: 14 }}>
            {st.t}
          </div>
          {st.blocks.map((b, bi) => renderBlock(b, bi))}
        </div>
        <button onClick={next} disabled={busy} style={{ ...ctaStyle, opacity: busy ? 0.7 : 1 }}>
          {busy ? t(lang, "loading") : nextLabel}
        </button>
      </>
    );
  }

  function renderBlock(b: LearnBlock, bi: number) {
    switch (b.type) {
      case "p":
        return (
          <p
            key={bi}
            style={{ fontSize: 14.5, lineHeight: 1.62, color: "var(--text)", margin: "0 0 13px" }}
          >
            {b.text}
          </p>
        );
      case "quote":
        return (
          <div
            key={bi}
            style={{
              borderLeft: `3px solid ${accent}`,
              background: "var(--surface-2)",
              borderRadius: "0 12px 12px 0",
              padding: "12px 14px",
              margin: "0 0 14px",
              fontSize: 13.5,
              lineHeight: 1.55,
              color: "var(--text)",
            }}
          >
            {b.text}
          </div>
        );
      case "label":
        return (
          <div
            key={bi}
            style={{
              fontSize: 11,
              fontWeight: 800,
              color: "var(--muted)",
              textTransform: "uppercase",
              letterSpacing: ".4px",
              margin: "4px 0 10px",
            }}
          >
            {b.text}
          </div>
        );
      case "call":
        return (
          <div
            key={bi}
            style={{
              display: "flex",
              gap: 11,
              background: soft,
              borderRadius: 13,
              padding: 13,
              margin: "0 0 14px",
            }}
          >
            <span
              style={{
                width: 24,
                height: 24,
                flex: "none",
                borderRadius: 999,
                background: accent,
                color: "#fff",
                display: "grid",
                placeItems: "center",
                fontWeight: 800,
                fontSize: 12,
              }}
            >
              {b.n}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: accent, marginBottom: 3 }}>
                {b.title}
              </div>
              <div style={{ fontSize: 13, lineHeight: 1.5, color: "var(--text)" }}>{b.text}</div>
            </div>
          </div>
        );
      case "cards":
        return (
          <div
            key={bi}
            style={{ display: "flex", flexDirection: "column", gap: 8, margin: "0 0 14px" }}
          >
            {b.items.map((c, ci) => (
              <div
                key={ci}
                style={{ background: "var(--surface-2)", borderRadius: 12, padding: "11px 13px" }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.35 }}>{c.title}</div>
                {c.sub && (
                  <div
                    style={{ fontSize: 12, color: "var(--muted)", marginTop: 3, lineHeight: 1.42 }}
                  >
                    {c.sub}
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      case "acc":
        return (
          <div
            key={bi}
            style={{ display: "flex", flexDirection: "column", gap: 8, margin: "0 0 8px" }}
          >
            {b.items.map((a, ai) => {
              const key = `${lStep}-${bi}-${ai}`;
              const open = !!accOpen[key];
              return (
                <div
                  key={ai}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 12,
                    overflow: "hidden",
                  }}
                >
                  <button
                    onClick={() => setAccOpen((o) => ({ ...o, [key]: !o[key] }))}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      background: "var(--surface)",
                      border: "none",
                      padding: "12px 13px",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <span
                      style={{
                        width: 24,
                        height: 24,
                        flex: "none",
                        borderRadius: 999,
                        background: soft,
                        color: accent,
                        display: "grid",
                        placeItems: "center",
                        fontWeight: 800,
                        fontSize: 12,
                      }}
                    >
                      {a.n}
                    </span>
                    <span style={{ flex: 1, fontSize: 13.5, fontWeight: 700, lineHeight: 1.3 }}>
                      {a.title}
                    </span>
                    <span
                      style={{
                        fontSize: 19,
                        color: "var(--faint)",
                        fontWeight: 700,
                        lineHeight: 1,
                      }}
                    >
                      {open ? "–" : "+"}
                    </span>
                  </button>
                  {open && (
                    <div
                      style={{
                        padding: "0 14px 13px 47px",
                        fontSize: 13,
                        lineHeight: 1.55,
                        color: "var(--muted)",
                      }}
                    >
                      {a.body}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
    }
  }

  // ─────────────── CHOICE ───────────────
  function renderChoice(st: ChoiceStep) {
    const correct = reveal && !!results[lStep];
    return (
      <>
        <div style={cardBox}>
          <span style={badge(softColor("#f59e0b", 0.15), "#d97706")}>
            💡 {t(lang, "lesson_apply")}
          </span>
          <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.25, marginBottom: 14 }}>
            {st.t}
          </div>
          <div
            style={{
              background: "var(--surface-2)",
              borderRadius: 13,
              padding: "13px 14px",
              marginBottom: 16,
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                color: "#d97706",
                marginBottom: 6,
                letterSpacing: ".3px",
              }}
            >
              {t(lang, "lesson_situation_label")}
            </div>
            <div style={{ fontSize: 14, lineHeight: 1.55, color: "var(--text)" }}>{st.sit}</div>
          </div>
          <div style={{ fontSize: 15, fontWeight: 750, lineHeight: 1.35, marginBottom: 12 }}>
            {st.q}
          </div>
          {st.opts.map((o, idx) => {
            const sel = lSel === idx;
            let bd = "var(--border)";
            let bg = "var(--surface)";
            let lb = accent;
            let mark = "";
            if (reveal) {
              if (o.ok) {
                bd = GOOD;
                bg = softColor(GOOD, 0.1);
                lb = GOOD;
                mark = "✓";
              } else if (sel) {
                bd = BAD;
                bg = softColor(BAD, 0.1);
                lb = BAD;
                mark = "✕";
              }
            } else if (sel) {
              bd = accent;
              bg = soft;
            }
            return (
              <button
                key={idx}
                onClick={() => !reveal && setLSel(idx)}
                disabled={reveal}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 11,
                  background: bg,
                  border: `1.5px solid ${bd}`,
                  borderRadius: 13,
                  padding: 13,
                  marginBottom: 9,
                  cursor: reveal ? "default" : "pointer",
                  textAlign: "left",
                  transition: "all .18s ease",
                }}
              >
                <span
                  style={{
                    width: 26,
                    height: 26,
                    flex: "none",
                    borderRadius: 999,
                    border: `1.5px solid ${lb}`,
                    color: lb,
                    display: "grid",
                    placeItems: "center",
                    fontWeight: 800,
                    fontSize: 12,
                  }}
                >
                  {LETTERS[idx]}
                </span>
                <span style={{ flex: 1, fontSize: 14, lineHeight: 1.35 }}>{o.text}</span>
                {mark && <span style={{ fontSize: 15, fontWeight: 800, color: lb }}>{mark}</span>}
              </button>
            );
          })}
          {reveal && (
            <div
              style={{
                marginTop: 6,
                borderRadius: 13,
                overflow: "hidden",
                border: `1.5px solid ${correct ? GOOD : BAD}`,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "11px 13px",
                  background: softColor(correct ? GOOD : BAD, 0.1),
                }}
              >
                <span
                  style={{
                    width: 22,
                    height: 22,
                    flex: "none",
                    borderRadius: 999,
                    background: correct ? GOOD : BAD,
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  {correct ? "✓" : "✕"}
                </span>
                <b style={{ fontSize: 14, color: correct ? GOOD : BAD }}>
                  {correct ? t(lang, "lesson_verdict_ok") : t(lang, "lesson_verdict_no")}
                </b>
              </div>
              <div
                style={{
                  padding: "12px 13px",
                  background: "var(--surface)",
                  fontSize: 13.5,
                  lineHeight: 1.55,
                  color: "var(--text)",
                }}
              >
                {st.fb}
              </div>
            </div>
          )}
        </div>
        {!reveal ? (
          <button
            onClick={() => lSel != null && record(st.opts[lSel].ok)}
            disabled={lSel == null}
            style={{ ...ctaStyle, opacity: lSel != null ? 1 : 0.5 }}
          >
            {t(lang, "check_answer")}
          </button>
        ) : (
          <button onClick={next} disabled={busy} style={{ ...ctaStyle, opacity: busy ? 0.7 : 1 }}>
            {busy ? t(lang, "loading") : nextLabel}
          </button>
        )}
      </>
    );
  }

  // ─────────────── MATCH ───────────────
  function renderMatch(st: MatchStep) {
    const usedKeys: Record<string, boolean> = {};
    Object.values(mPairs).forEach((k) => (usedKeys[k] = true));
    const correct = reveal && !!results[lStep];
    const filledCount = Object.keys(mPairs).length;

    function assign(key: string) {
      if (reveal || mSel == null) return;
      setMPairs((p) => ({ ...p, [mSel]: key }));
      setMSel(null);
    }
    function check() {
      const ok = st.left.every((_, idx) => mPairs[idx] === st.ans[idx]);
      record(ok);
    }

    return (
      <>
        <div style={{ ...cardBox, padding: 16 }}>
          <span style={badge(softColor("#14b8a6", 0.15), "#0f9488")}>
            🧩 {t(lang, "lesson_question")}
          </span>
          <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.25, marginBottom: 8 }}>
            {st.t}
          </div>
          <div style={{ fontSize: 13.5, color: "var(--muted)", lineHeight: 1.5, marginBottom: 14 }}>
            {st.prompt}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 11 }}>
            <div>
              <div
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  color: "var(--muted)",
                  letterSpacing: ".3px",
                  marginBottom: 8,
                }}
              >
                {t(lang, "lesson_left_col")}
              </div>
              {st.left.map((txt, idx) => {
                const asg = mPairs[idx];
                const sel = mSel === idx;
                let bd = sel ? accent : "var(--border)";
                let bg = sel ? soft : "var(--surface)";
                let bc = accent;
                if (reveal) {
                  const good = asg === st.ans[idx];
                  bd = good ? GOOD : BAD;
                  bg = softColor(good ? GOOD : BAD, 0.09);
                  bc = good ? GOOD : BAD;
                }
                return (
                  <button
                    key={idx}
                    onClick={() => !reveal && setMSel(idx)}
                    disabled={reveal}
                    style={{
                      width: "100%",
                      display: "flex",
                      gap: 7,
                      alignItems: "flex-start",
                      background: bg,
                      border: `1.5px solid ${bd}`,
                      borderRadius: 11,
                      padding: 9,
                      marginBottom: 8,
                      cursor: reveal ? "default" : "pointer",
                      textAlign: "left",
                      transition: "all .15s ease",
                    }}
                  >
                    <span style={numBox}>{idx + 1}</span>
                    <span style={{ flex: 1, fontSize: 11, lineHeight: 1.28 }}>{txt}</span>
                    {asg && (
                      <span
                        style={{
                          width: 17,
                          height: 17,
                          flex: "none",
                          borderRadius: 999,
                          background: bc,
                          color: "#fff",
                          display: "grid",
                          placeItems: "center",
                          fontSize: 9.5,
                          fontWeight: 800,
                        }}
                      >
                        {asg}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div>
              <div
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  color: "var(--muted)",
                  letterSpacing: ".3px",
                  marginBottom: 8,
                }}
              >
                {t(lang, "lesson_right_col")}
              </div>
              {st.right.map((r) => {
                const used = !!usedKeys[r.key];
                return (
                  <button
                    key={r.key}
                    onClick={() => assign(r.key)}
                    disabled={reveal}
                    style={{
                      width: "100%",
                      display: "flex",
                      gap: 7,
                      alignItems: "flex-start",
                      background: "var(--surface)",
                      border: "1.5px solid var(--border)",
                      borderRadius: 11,
                      padding: 9,
                      marginBottom: 8,
                      cursor: reveal ? "default" : "pointer",
                      textAlign: "left",
                      opacity: used && !reveal ? 0.45 : 1,
                      transition: "all .15s ease",
                    }}
                  >
                    <span style={numBox}>{r.key}</span>
                    <span style={{ flex: 1, fontSize: 11, lineHeight: 1.28 }}>{r.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {!reveal && (
            <div
              style={{ fontSize: 11.5, color: "var(--faint)", textAlign: "center", marginTop: 4 }}
            >
              {t(lang, "lesson_match_hint")}
            </div>
          )}
          {reveal && (
            <div
              style={{
                marginTop: 14,
                borderRadius: 13,
                border: `1.5px solid ${correct ? GOOD : BAD}`,
                overflow: "hidden",
              }}
            >
              <div
                style={{ padding: "11px 13px", background: softColor(correct ? GOOD : BAD, 0.1) }}
              >
                <b style={{ fontSize: 14, color: correct ? GOOD : BAD }}>
                  {correct ? t(lang, "lesson_verdict_ok") : t(lang, "lesson_verdict_no")}
                </b>
              </div>
              <div style={{ padding: "12px 13px", background: "var(--surface)" }}>
                {st.fb.map((f, fi) => (
                  <div
                    key={fi}
                    style={{
                      fontSize: 12.5,
                      lineHeight: 1.5,
                      color: "var(--text)",
                      marginBottom: 7,
                    }}
                  >
                    {f}
                  </div>
                ))}
                <div
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    color: "var(--muted)",
                    margin: "11px 0 7px",
                    letterSpacing: ".3px",
                  }}
                >
                  {t(lang, "lesson_correct_pairs")}
                </div>
                {st.left.map((_, idx) => {
                  const k = st.ans[idx];
                  const label = (st.right.find((r) => r.key === k) || { label: "" }).label;
                  return (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        gap: 7,
                        alignItems: "center",
                        fontSize: 12,
                        marginBottom: 5,
                      }}
                    >
                      <span style={{ ...numBox, width: 16, height: 16, fontSize: 9 }}>
                        {idx + 1}
                      </span>
                      <b style={{ color: GOOD }}>→ {k}.</b>
                      <span style={{ color: "var(--muted)", flex: 1, minWidth: 0 }}>{label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        {!reveal ? (
          <button
            onClick={check}
            disabled={filledCount < st.left.length}
            style={{ ...ctaStyle, opacity: filledCount >= st.left.length ? 1 : 0.5 }}
          >
            {t(lang, "check_answer")}
          </button>
        ) : (
          <button onClick={next} disabled={busy} style={{ ...ctaStyle, opacity: busy ? 0.7 : 1 }}>
            {busy ? t(lang, "loading") : nextLabel}
          </button>
        )}
      </>
    );
  }

  // ─────────────── ORDER ───────────────
  function renderOrder(st: OrderStep) {
    const correct = reveal && !!results[lStep];

    function place(key: string) {
      if (reveal || oPlaced.includes(key)) return;
      setOPlaced((p) => [...p, key]);
    }
    function remove(idx: number) {
      if (reveal) return;
      setOPlaced((p) => p.filter((_, i) => i !== idx));
    }
    function check() {
      const ok = st.items.every((_, idx) => oPlaced[idx] === st.ans[idx]);
      record(ok);
    }

    return (
      <>
        <div style={{ ...cardBox, padding: 16 }}>
          <span style={badge(softColor("#14b8a6", 0.15), "#0f9488")}>
            🔢 {t(lang, "lesson_question")}
          </span>
          <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.25, marginBottom: 8 }}>
            {st.t}
          </div>
          <div style={{ fontSize: 13.5, color: "var(--muted)", lineHeight: 1.5, marginBottom: 14 }}>
            {st.prompt}
          </div>
          <div
            style={{
              fontSize: 10,
              fontWeight: 800,
              color: "var(--muted)",
              letterSpacing: ".3px",
              marginBottom: 8,
            }}
          >
            {t(lang, "lesson_order_slots")}
          </div>
          {st.items.map((_, idx) => {
            const key = oPlaced[idx];
            const it = key ? st.items.find((x) => x.key === key) : null;
            let bd = "var(--border)";
            let bg = "var(--surface-2)";
            if (key) {
              bd = accent;
              bg = "var(--surface)";
            }
            if (reveal && key) {
              const good = st.ans[idx] === key;
              bd = good ? GOOD : BAD;
              bg = softColor(good ? GOOD : BAD, 0.09);
            }
            return (
              <div
                key={idx}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  background: bg,
                  border: `1.5px solid ${bd}`,
                  borderRadius: 11,
                  padding: "10px 11px",
                  marginBottom: 8,
                  minHeight: 22,
                }}
              >
                <span style={{ ...numBox, width: 20, height: 20, borderRadius: 6, fontSize: 11 }}>
                  {idx + 1}
                </span>
                {it && (
                  <span style={{ flex: 1, fontSize: 12, lineHeight: 1.3 }}>
                    <b>{it.key}.</b> {it.label}
                  </span>
                )}
                {key && (
                  <button
                    onClick={() => remove(idx)}
                    aria-label={t(lang, "admin_delete")}
                    style={{
                      border: "none",
                      background: "none",
                      color: "var(--muted)",
                      fontSize: 20,
                      cursor: "pointer",
                      padding: "0 6px",
                      lineHeight: 1,
                      minWidth: 28,
                      minHeight: 28,
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
          <div
            style={{
              fontSize: 10,
              fontWeight: 800,
              color: "var(--muted)",
              letterSpacing: ".3px",
              margin: "14px 0 8px",
            }}
          >
            {t(lang, "lesson_order_pool")}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {st.items.map((it) => {
              const used = oPlaced.includes(it.key);
              return (
                <button
                  key={it.key}
                  onClick={() => place(it.key)}
                  disabled={reveal || used}
                  style={{
                    width: "100%",
                    display: "flex",
                    gap: 9,
                    alignItems: "flex-start",
                    background: "var(--surface)",
                    border: "1.5px solid var(--border)",
                    borderRadius: 11,
                    padding: "10px 11px",
                    cursor: reveal || used ? "default" : "pointer",
                    textAlign: "left",
                    opacity: used ? 0.4 : 1,
                    transition: "all .15s ease",
                  }}
                >
                  <span style={{ ...numBox, width: 20, height: 20, borderRadius: 6, fontSize: 11 }}>
                    {it.key}
                  </span>
                  <span style={{ flex: 1, fontSize: 12, lineHeight: 1.3 }}>{it.label}</span>
                </button>
              );
            })}
          </div>
          {reveal && (
            <div
              style={{
                marginTop: 14,
                borderRadius: 13,
                border: `1.5px solid ${correct ? GOOD : BAD}`,
                overflow: "hidden",
              }}
            >
              <div
                style={{ padding: "11px 13px", background: softColor(correct ? GOOD : BAD, 0.1) }}
              >
                <b style={{ fontSize: 14, color: correct ? GOOD : BAD }}>
                  {correct ? t(lang, "lesson_verdict_ok") : t(lang, "lesson_verdict_no")}
                </b>
                <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 3 }}>
                  {t(lang, "correct")}: {st.ans.join(" → ")}
                </div>
              </div>
              <div style={{ padding: "12px 13px", background: "var(--surface)" }}>
                {st.expl.map((e, ei) => (
                  <div key={ei} style={{ marginBottom: 9 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: GOOD }}>
                      {e.key} — {e.title}
                    </div>
                    <div
                      style={{
                        fontSize: 12.5,
                        lineHeight: 1.5,
                        color: "var(--text)",
                        marginTop: 2,
                      }}
                    >
                      {e.body}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        {!reveal ? (
          <button
            onClick={check}
            disabled={oPlaced.length < st.items.length}
            style={{ ...ctaStyle, opacity: oPlaced.length >= st.items.length ? 1 : 0.5 }}
          >
            {t(lang, "check_answer")}
          </button>
        ) : (
          <button onClick={next} disabled={busy} style={{ ...ctaStyle, opacity: busy ? 0.7 : 1 }}>
            {busy ? t(lang, "loading") : nextLabel}
          </button>
        )}
      </>
    );
  }
}

const fill: CSSProperties = {
  position: "fixed",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  background: "var(--canvas)",
  color: "var(--text)",
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};

const cardBox: CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: 18,
  padding: 18,
  boxShadow: "var(--shadow)",
  animation: "mpRise .3s ease both",
};

const numBox: CSSProperties = {
  width: 17,
  height: 17,
  flex: "none",
  borderRadius: 5,
  background: "var(--surface-2)",
  color: "var(--muted)",
  display: "grid",
  placeItems: "center",
  fontSize: 9.5,
  fontWeight: 800,
};

function badge(bg: string, color: string): CSSProperties {
  return {
    display: "inline-block",
    fontSize: 10.5,
    fontWeight: 800,
    padding: "4px 10px",
    borderRadius: 999,
    background: bg,
    color,
    marginBottom: 11,
  };
}
