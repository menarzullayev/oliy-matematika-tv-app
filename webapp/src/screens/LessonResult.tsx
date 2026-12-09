import type { CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";

/**
 * Dars natijasi — .dc.html spec `vals_lesson_result` / `isLessonResult` (1064-1087)
 * 1:1. Conic-gradient halqa (foiz + baho), nom + tavsif, 3 plitka
 * (to‘g‘ri/mavzular/amaliy), savol natijalari qatorlari, "Qaytadan" + "Modulga".
 *
 * MA'LUMOT-BO'SHLIG'I: real darsда strukturalangan savol qadamlari YO'Q
 * (`total===0`). Shunda ballash o'rniga toza "dars tugatildi" holati ko'rsatiladi
 * (progressPercent bo'yicha), 1:1-uslubda. Savol qadamlar bo'lsa — to'liq ballash.
 */

const GOOD = "#16a34a";
const AMBER = "#f59e0b";
const BAD = "#ef4444";

export function LessonResult({
  lang,
  accent,
  total,
  correct,
  learnCount,
  progressPercent,
  rows,
  onAgain,
  onBack,
  saveError,
  onRetrySave,
}: {
  lang: Lang;
  accent: string;
  total: number;
  correct: number;
  learnCount: number;
  progressPercent: number;
  rows: { ok: boolean }[];
  onAgain: () => void;
  onBack: () => void;
  saveError?: boolean;
  onRetrySave?: () => void;
}) {
  const scored = total > 0;
  const pct = scored
    ? Math.round((correct / total) * 100)
    : Math.max(0, Math.min(100, progressPercent || 100));
  const col = pct >= 70 ? GOOD : pct >= 50 ? AMBER : BAD;

  const grades: { min: number; g: string; name: string }[] = [
    { min: 90, g: "A", name: t(lang, "lr_grade_excellent") },
    { min: 70, g: "B", name: t(lang, "lr_grade_good") },
    { min: 50, g: "C", name: t(lang, "lr_grade_ok") },
    { min: 0, g: "D", name: t(lang, "lr_grade_retry") },
  ];
  const gr = grades.find((g) => pct >= g.min) ?? grades[grades.length - 1];

  const name = scored ? `${gr.g} — ${gr.name}` : t(lang, "lesson_completed_title");
  const desc = scored
    ? pct >= 70
      ? t(lang, "lr_desc_good")
      : t(lang, "lr_desc_bad")
    : t(lang, "lesson_completed_desc");

  const ring = `radial-gradient(var(--surface) 55%, transparent 56%), conic-gradient(${col} ${pct * 3.6}deg, var(--surface-2) 0)`;

  // Toza tugatilish holatida bitta "o‘qib chiqildi" qatori.
  const displayRows = scored ? rows : [{ ok: true }];

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div
          style={{
            maxWidth: 640,
            margin: "0 auto",
            padding: "10px 16px 120px",
            textAlign: "center",
          }}
        >
          {/* [C4/P1] Tugatish saqlanmadi — halol ogohlantirish + qayta urinish */}
          {saveError && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                textAlign: "left",
                background: softColor("#f59e0b", 0.12),
                border: `1px solid ${softColor("#f59e0b", 0.3)}`,
                borderRadius: 13,
                padding: "11px 13px",
                marginBottom: 14,
              }}
            >
              <Icon name="alert" color="#f59e0b" size={17} />
              <span style={{ flex: 1, fontSize: 12, color: "var(--text)", lineHeight: 1.4 }}>
                {t(lang, "lesson_save_failed")}
              </span>
              {onRetrySave && (
                <button
                  onClick={onRetrySave}
                  style={{
                    flex: "none",
                    border: "none",
                    borderRadius: 9,
                    background: "#f59e0b",
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: 12,
                    padding: "7px 12px",
                    cursor: "pointer",
                    fontFamily: "inherit",
                  }}
                >
                  {t(lang, "err_retry")}
                </button>
              )}
            </div>
          )}
          {/* Halqa */}
          <div
            style={{
              width: 118,
              height: 118,
              margin: "8px auto 0",
              borderRadius: 999,
              background: ring,
              display: "grid",
              placeItems: "center",
              animation: "mpPop .5s ease both",
            }}
          >
            <div>
              <div style={{ fontSize: 29, fontWeight: 800, color: col, lineHeight: 1 }}>{pct}%</div>
              <div style={{ fontSize: 13, fontWeight: 800, color: col, marginTop: 2 }}>
                {scored ? gr.g : "✓"}
              </div>
            </div>
          </div>

          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 16 }}>{name}</div>
          <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 4, lineHeight: 1.45 }}>
            {desc}
          </div>

          {/* Plitkalar */}
          <div
            style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 9, marginTop: 18 }}
          >
            <Tile
              value={scored ? `${correct}/${total}` : "✓"}
              label={t(lang, "lr_correct_answer")}
              color={col}
            />
            <Tile value={learnCount} label={t(lang, "lr_topics")} />
            <Tile value={total} label={t(lang, "lr_practice")} />
          </div>

          {/* Qatorlar */}
          <div style={{ textAlign: "left", marginTop: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 750, margin: "0 2px 10px" }}>
              {t(lang, "lr_question_results")}:
            </div>
            {displayRows.map((r, idx) => {
              const c = r.ok ? GOOD : BAD;
              const label = scored
                ? `${idx + 1}-${t(lang, "lesson_question").toLowerCase()}`
                : t(lang, "lr_read_row");
              const state = r.ok ? t(lang, "lr_correct_answer") : t(lang, "lr_wrong_answer");
              return (
                <div
                  key={idx}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    background: softColor(c, 0.08),
                    borderRadius: 12,
                    padding: "11px 13px",
                    marginBottom: 8,
                  }}
                >
                  <span
                    style={{
                      width: 22,
                      height: 22,
                      flex: "none",
                      borderRadius: 999,
                      background: c,
                      color: "#fff",
                      display: "grid",
                      placeItems: "center",
                      fontSize: 12,
                      fontWeight: 800,
                    }}
                  >
                    {r.ok ? "✓" : "✕"}
                  </span>
                  <span style={{ flex: 1, fontSize: 13 }}>
                    <b>{label}</b>
                    {scored && <> — {state}</>}
                  </span>
                </div>
              );
            })}
          </div>

          <button
            onClick={onAgain}
            style={{
              width: "100%",
              marginTop: 16,
              border: "none",
              borderRadius: 14,
              background: "var(--course)",
              color: "#fff",
              fontWeight: 800,
              fontSize: 14.5,
              padding: 14,
              cursor: "pointer",
              boxShadow: "0 8px 20px rgba(34,197,94,.3)",
            }}
          >
            🔁 {t(lang, "lr_again")}
          </button>
          <button
            onClick={onBack}
            style={{
              width: "100%",
              marginTop: 9,
              border: "1px solid var(--border)",
              borderRadius: 14,
              background: "var(--surface)",
              color: "var(--text)",
              fontWeight: 700,
              fontSize: 14,
              padding: 13,
              cursor: "pointer",
            }}
          >
            {t(lang, "lr_back_module")}
          </button>
        </div>
      </div>
    </div>
  );
}

function Tile({ value, label, color }: { value: string | number; label: string; color?: string }) {
  return (
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 14,
        padding: "13px 6px",
        boxShadow: "var(--shadow)",
      }}
    >
      <div style={{ fontSize: 19, fontWeight: 800, color: color ?? "var(--text)" }}>{value}</div>
      <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 2 }}>{label}</div>
    </div>
  );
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
