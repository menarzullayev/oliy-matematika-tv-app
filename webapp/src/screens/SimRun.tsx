import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import { haptic } from "../telegram";
import { useBottomButton } from "../useBottomButton";
import { submitChoice, finishSimulator } from "../api";
import type { Situation, SimulatorFinishResult, SimulatorStart, StatDef, StatMap } from "../types";

/**
 * Simulyator runner — .dc.html spec `vals_sim_run` / `isSimRun` (763-829) 1:1.
 * Yuqorida 4 KPI bar (rang bo'sag'alari >=66 yashil / >=40 sariq / qolgan qizil),
 * vaziyat matni, ABCD tanlov tugmalari; tanlangач submitChoice → REVEAL:
 * har-KPI delta chip (+/- yashil/qizil) + verdikt (delta yig'indisidan) →
 * "Keyingi vaziyat"; oxirida finishSimulator → onDone.
 *
 * Halollik: server tanlovdan OLDIN statEffects yubormaydi. Delta faqat
 * submitChoice qaytargan yangi statlar - oldingi statlar bo'yicha hisoblanadi.
 * Server "to'g'ri variant"ни bermaydi — shu bois oshkorlashда faqat tanlangan
 * variant (delta yig'indisiga qarab) yashil/qizil bo'yaladi, boshqasi so'nadi.
 */

const GOOD = "#16a34a";
const BAD = "#ef4444";
const AMBER = "#f59e0b";

function kpiIcon(key: string): string {
  const k = (key || "").toLowerCase();
  if (k.includes("edu") || k.includes("talim") || k.includes("ta’lim") || k.includes("sifat"))
    return "bookOpen";
  if (k.includes("team") || k.includes("jamoa") || k.includes("ruh")) return "users";
  if (k.includes("rep") || k.includes("obro")) return "star";
  if (k.includes("res") || k.includes("resurs")) return "box";
  return "activity";
}

function barColor(v: number): string {
  return v >= 66 ? GOOD : v >= 40 ? AMBER : BAD;
}

const LETTERS = "ABCDEFGH";

export function SimRun({
  start,
  lang,
  onDone,
}: {
  start: SimulatorStart;
  lang: string;
  onDone: (r: SimulatorFinishResult) => void;
}) {
  const statDefs: StatDef[] = start.statDefs ?? [];
  const total = start.total;

  const [situation, setSituation] = useState<Situation | null>(start.situation);
  const [stats, setStats] = useState<StatMap>(start.stats);
  const [deltas, setDeltas] = useState<StatMap>({});
  const [revealed, setRevealed] = useState(false);
  const [pickedIdx, setPickedIdx] = useState<number | null>(null);
  const [good, setGood] = useState(false);
  const [pending, setPending] = useState<{ situation: Situation | null; done: boolean } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  // Boshlanishda vaziyat bo'lmasa (darhol yakun) — finishlash.
  useEffect(() => {
    if (!situation) void finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, []);

  async function finish() {
    if (busy) return;
    setBusy(true);
    try {
      onDone(await finishSimulator(start.attemptId, lang));
    } finally {
      setBusy(false);
    }
  }

  async function pick(choiceId: string, idx: number) {
    if (busy || revealed || !situation) return;
    setBusy(true);
    try {
      const res = await submitChoice(start.attemptId, situation.id, choiceId, lang);
      const d: StatMap = {};
      let sum = 0;
      for (const def of statDefs) {
        const nv = res.stats[def.key] ?? stats[def.key] ?? 0;
        const delta = nv - (stats[def.key] ?? 0);
        d[def.key] = delta;
        sum += delta;
      }
      setStats(res.stats);
      setDeltas(d);
      setPickedIdx(idx);
      setGood(sum > 0);
      setPending({ situation: res.situation, done: res.done });
      setRevealed(true);
      haptic(sum > 0 ? "success" : "error");
    } finally {
      setBusy(false);
    }
  }

  function next() {
    if (!pending) return;
    if (pending.done || !pending.situation) {
      void finish();
      return;
    }
    setSituation(pending.situation);
    setRevealed(false);
    setPickedIdx(null);
    setDeltas({});
    setPending(null);
  }

  // [BottomButton] javobdan keyin "Keyingi vaziyat"/"Yakunlash" — Telegram pastki tugmasida (fallback: sahifa tugmasi)
  const lastSituation = !!situation && situation.index + 1 >= total;
  const nativePrimary = useBottomButton({
    text: lastSituation ? t(lang, "do_finish") : t(lang, "sim_next_situation"),
    visible: !!situation && revealed,
    enabled: !busy,
    progress: busy && revealed,
    onClick: next,
  });

  if (!situation) {
    return (
      <div style={fill}>
        <div style={{ margin: "auto", color: "var(--muted)" }}>{t(lang, "loading")}</div>
      </div>
    );
  }

  const idx = situation.index;
  const isLast = idx + 1 >= total;
  const progress = Math.round(((idx + (revealed ? 1 : 0)) / total) * 100);
  const choices = [...situation.choices].sort((a, b) => a.order - b.order);

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 120px" }}>
          {/* Progress + hisoblagich */}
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
                background: start.statDefs ? "var(--sim)" : "#8b5cf6",
                transition: "width .4s ease",
              }}
            />
          </div>
          <div style={{ fontSize: 12, color: "var(--muted)", fontWeight: 700, marginBottom: 12 }}>
            {t(lang, "sim_situation")} {idx + 1}/{total}
          </div>

          {/* KPI barlar (2 ustun) */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "9px 12px",
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 16,
              padding: "12px 13px",
              marginBottom: 16,
              boxShadow: "var(--shadow)",
            }}
          >
            {statDefs.map((def) => {
              const v = stats[def.key] ?? 0;
              const eff = revealed ? (deltas[def.key] ?? 0) : 0;
              return (
                <div key={def.key}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: 11,
                      marginBottom: 4,
                    }}
                  >
                    <span
                      style={{
                        fontWeight: 700,
                        color: "var(--muted)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <Icon name={kpiIcon(def.key)} color="var(--faint)" size={13} />
                      {def.label ?? def.key}
                    </span>
                    <span style={{ display: "flex", gap: 5, alignItems: "center", flex: "none" }}>
                      {eff !== 0 && (
                        <span
                          style={{ fontSize: 10, fontWeight: 800, color: eff > 0 ? GOOD : BAD }}
                        >
                          {eff > 0 ? `+${eff}` : eff}
                        </span>
                      )}
                      <b style={{ fontSize: 12.5 }}>{v}</b>
                    </span>
                  </div>
                  <div
                    style={{
                      height: 6,
                      borderRadius: 999,
                      background: "var(--surface-2)",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${Math.max(0, Math.min(100, v))}%`,
                        borderRadius: 999,
                        background: barColor(v),
                        transition: "width .5s ease",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Vaziyat matni */}
          <div
            key={situation.id}
            style={{
              fontSize: 17,
              fontWeight: 750,
              lineHeight: 1.4,
              marginBottom: 14,
              animation: "mpRise .3s ease both",
            }}
          >
            {situation.content}
          </div>

          {/* Tanlovlar */}
          {choices.map((c, i) => {
            const picked = pickedIdx === i;
            let bd = "var(--border)";
            let bg = "var(--surface)";
            let op = 1;
            let mark = "";
            let markBg = "transparent";
            if (revealed) {
              if (picked) {
                bd = good ? GOOD : BAD;
                bg = softColor(good ? GOOD : BAD, 0.12);
                mark = good ? "✓" : "✕";
                markBg = good ? GOOD : BAD;
              } else {
                op = 0.5;
              }
            }
            const style: CSSProperties = {
              width: "100%",
              display: "flex",
              alignItems: "center",
              gap: 11,
              background: bg,
              border: `1.5px solid ${bd}`,
              borderRadius: 14,
              padding: 14,
              marginBottom: 9,
              cursor: revealed ? "default" : "pointer",
              boxShadow: "var(--shadow)",
              textAlign: "left",
              opacity: op,
              transition: "border-color .25s ease, background .25s ease, opacity .25s ease",
            };
            return (
              <button
                key={c.id}
                onClick={() => pick(c.id, i)}
                disabled={busy || revealed}
                style={style}
              >
                <span
                  style={{
                    width: 27,
                    height: 27,
                    flex: "none",
                    borderRadius: 8,
                    background: start.statDefs ? "var(--sim)" : "#8b5cf6",
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    fontWeight: 800,
                    fontSize: 13,
                  }}
                >
                  {LETTERS[i]}
                </span>
                <span style={{ flex: 1, fontSize: 14, lineHeight: 1.35, color: "var(--text)" }}>
                  {c.text}
                </span>
                {mark && (
                  <span
                    style={{
                      width: 22,
                      height: 22,
                      flex: "none",
                      borderRadius: 999,
                      background: markBg,
                      color: "#fff",
                      display: "grid",
                      placeItems: "center",
                      fontSize: 12,
                      fontWeight: 800,
                    }}
                  >
                    {mark}
                  </span>
                )}
              </button>
            );
          })}

          {/* Oshkorlash: verdikt + delta chiplar */}
          {revealed && (
            <>
              <div
                style={{
                  marginTop: 14,
                  borderRadius: 16,
                  overflow: "hidden",
                  border: `1.5px solid ${good ? GOOD : BAD}`,
                  boxShadow: "var(--shadow)",
                  animation: "mpRise .3s ease both",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 9,
                    padding: "12px 14px",
                    background: softColor(good ? GOOD : BAD, 0.12),
                  }}
                >
                  <span
                    style={{
                      width: 26,
                      height: 26,
                      flex: "none",
                      borderRadius: 999,
                      background: good ? GOOD : BAD,
                      color: "#fff",
                      display: "grid",
                      placeItems: "center",
                      fontSize: 14,
                      fontWeight: 800,
                    }}
                  >
                    {good ? "✓" : "✕"}
                  </span>
                  <span style={{ fontSize: 15, fontWeight: 800, color: good ? GOOD : BAD }}>
                    {good ? t(lang, "sim_good_verdict") : t(lang, "sim_bad_verdict")}
                  </span>
                </div>
                <div style={{ padding: 14, background: "var(--surface)" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 6 }}>
                    {statDefs.map((def) => {
                      const v = deltas[def.key] ?? 0;
                      const col = v > 0 ? GOOD : v < 0 ? BAD : "var(--muted)";
                      const bg =
                        v > 0
                          ? softColor(GOOD, 0.12)
                          : v < 0
                            ? softColor(BAD, 0.12)
                            : "var(--surface-2)";
                      return (
                        <div
                          key={def.key}
                          style={{
                            textAlign: "center",
                            background: bg,
                            borderRadius: 10,
                            padding: "8px 3px",
                          }}
                        >
                          <div
                            style={{
                              height: 16,
                              display: "flex",
                              justifyContent: "center",
                              marginBottom: 1,
                            }}
                          >
                            <Icon name={kpiIcon(def.key)} color="var(--faint)" size={13} />
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 800, color: col, marginTop: 2 }}>
                            {v > 0 ? `+${v}` : v < 0 ? String(v) : "0"}
                          </div>
                          <div
                            style={{
                              fontSize: 8.5,
                              color: "var(--muted)",
                              fontWeight: 600,
                              lineHeight: 1.1,
                              marginTop: 2,
                            }}
                          >
                            {def.label ?? def.key}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {!nativePrimary && (
                <button
                  onClick={next}
                  disabled={busy}
                  style={{
                    width: "100%",
                    marginTop: 14,
                    border: "none",
                    borderRadius: 15,
                    background: start.statDefs ? "var(--sim)" : "#8b5cf6",
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: 15,
                    padding: 15,
                    cursor: "pointer",
                    opacity: busy ? 0.7 : 1,
                    boxShadow: "0 10px 24px rgba(0,0,0,.18)",
                  }}
                >
                  {isLast ? `${t(lang, "do_finish")} →` : `${t(lang, "sim_next_situation")} →`}
                </button>
              )}
            </>
          )}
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
