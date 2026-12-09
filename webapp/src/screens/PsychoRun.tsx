import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { t } from "../i18n";
import { haptic } from "../telegram";
import { submitChoice, finishPsycho } from "../api";
import type { Situation, SimulatorStart, PsychoFinishResult } from "../types";

/**
 * [psycho] Arxetip profil runner — Simulyator engine'ni qayta ishlatadi, LEKIN
 * "to'g'ri javob yo'q": jonli KPI bar, delta chip va ✓/✕ verdikt YO'Q. Faqat
 * vaziyat → tanlov → keyingi vaziyat. Trait effektlari server-only (submitdan
 * oldin yuborilmaydi) — bu yerda ular umuman ko'rsatilmaydi (bias oldi olinadi).
 */

const PURPLE = "#8b5cf6";
const LETTERS = "ABCDEFGH";

export function PsychoRun({
  start,
  lang,
  onDone,
}: {
  start: SimulatorStart;
  lang: string;
  onDone: (r: PsychoFinishResult) => void;
}) {
  const total = start.total;
  const [situation, setSituation] = useState<Situation | null>(start.situation);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!situation) void finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, []);

  async function finish() {
    if (busy) return;
    setBusy(true);
    try {
      onDone(await finishPsycho(start.attemptId, lang));
    } finally {
      setBusy(false);
    }
  }

  async function pick(choiceId: string) {
    if (busy || !situation) return;
    setBusy(true);
    try {
      const res = await submitChoice(start.attemptId, situation.id, choiceId, lang);
      haptic("light"); // neytral — "to'g'ri/xato" emas
      if (res.done || !res.situation) {
        onDone(await finishPsycho(start.attemptId, lang));
      } else {
        setSituation(res.situation);
      }
    } finally {
      setBusy(false);
    }
  }

  if (!situation) {
    return (
      <div style={fill}>
        <div style={{ margin: "auto", color: "var(--muted)" }}>{t(lang, "loading")}</div>
      </div>
    );
  }

  const idx = situation.index;
  const progress = Math.round((idx / total) * 100);
  const choices = [...situation.choices].sort((a, b) => a.order - b.order);

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 120px" }}>
          {/* Progress */}
          <div
            style={{
              height: 7,
              borderRadius: 999,
              background: "var(--surface-2)",
              overflow: "hidden",
              margin: "6px 0 5px",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${progress}%`,
                borderRadius: 999,
                background: PURPLE,
                transition: "width .4s ease",
              }}
            />
          </div>
          <div style={{ fontSize: 12, color: "var(--muted)", fontWeight: 700, marginBottom: 16 }}>
            {t(lang, "psycho_q")} {idx + 1}/{total}
          </div>

          {/* Vaziyat */}
          <div
            key={situation.id}
            style={{
              fontSize: 17,
              fontWeight: 750,
              lineHeight: 1.45,
              marginBottom: 18,
              animation: "mpRise .3s ease both",
            }}
          >
            {situation.content}
          </div>

          {/* Tanlovlar — neytral (verdikt yo'q) */}
          {choices.map((c, i) => (
            <button
              key={c.id}
              onClick={() => void pick(c.id)}
              disabled={busy}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 11,
                background: "var(--surface)",
                border: "1.5px solid var(--border)",
                borderRadius: 14,
                padding: 15,
                marginBottom: 10,
                cursor: busy ? "default" : "pointer",
                boxShadow: "var(--shadow)",
                textAlign: "left",
                opacity: busy ? 0.7 : 1,
                transition: "opacity .2s ease",
              }}
            >
              <span
                style={{
                  width: 27,
                  height: 27,
                  flex: "none",
                  borderRadius: 8,
                  background: PURPLE,
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 800,
                  fontSize: 13,
                }}
              >
                {LETTERS[i]}
              </span>
              <span style={{ flex: 1, fontSize: 14.5, lineHeight: 1.4, color: "var(--text)" }}>
                {c.text}
              </span>
            </button>
          ))}

          <p
            style={{
              fontSize: 11.5,
              color: "var(--muted)",
              textAlign: "center",
              marginTop: 14,
              lineHeight: 1.5,
            }}
          >
            {t(lang, "psycho_no_right")}
          </p>
        </div>
      </div>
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
