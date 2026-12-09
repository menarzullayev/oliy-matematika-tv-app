import type { CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import type { SimulatorFinishResult, StatDef } from "../types";

/**
 * Simulyator natijasi — .dc.html spec `vals_sim_result` / `isSimResult` (831-859) 1:1.
 * Rank hero (emoji mpPop, DARAJA yorlig'i, nom, tavsif) + umumiy ball karta +
 * har-KPI bar (statDefs yorliqlari, rang bo'sag'alari >=66/>=40) + ortga CTA.
 *
 * Immersive ekran (o'z full-screen konteyneri). statDefs lokalizatsiyalangan
 * yorliqlar uchun; bo'lmasa kalitning o'zi ishlatiladi.
 */

const GOOD = "#16a34a";
const AMBER = "#f59e0b";
const BAD = "#ef4444";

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

export function SimResult({
  lang,
  result,
  onBack,
}: {
  lang: Lang;
  result: SimulatorFinishResult;
  onBack: () => void;
}) {
  const statDefs: StatDef[] = result.statDefs ?? [];
  const labels: Record<string, string> = {};
  for (const d of statDefs) labels[d.key] = d.label ?? d.key;
  const kpis = Object.entries(result.stats).map(([key, val]) => ({
    key,
    label: labels[key] ?? key,
    val,
  }));

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div
          style={{
            maxWidth: 640,
            margin: "0 auto",
            padding: "16px 16px 120px",
            textAlign: "center",
          }}
        >
          {/* Rank hero */}
          <div
            style={{ fontSize: 70, marginTop: 14, animation: "mpPop .5s ease both", lineHeight: 1 }}
          >
            {result.rank?.emoji ?? "🏁"}
          </div>
          <div
            style={{
              fontSize: 11,
              color: "var(--muted)",
              textTransform: "uppercase",
              letterSpacing: ".5px",
              fontWeight: 700,
              marginTop: 6,
            }}
          >
            {t(lang, "sim_rank_label")}
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 2 }}>
            {result.rank?.name ?? `${result.score} ${t(lang, "ball_word").toLowerCase()}`}
          </div>
          {result.rank?.desc && (
            <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 4 }}>
              {result.rank.desc}
            </div>
          )}

          {/* Umumiy ball */}
          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 16,
              padding: "14px 16px",
              margin: "18px 0 10px",
              boxShadow: "var(--shadow)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: "var(--muted)",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Icon name="star" color="var(--sim)" size={16} />
              {t(lang, "total_score")}
            </span>
            <b style={{ fontSize: 20, color: "var(--sim)" }}>{result.score}</b>
          </div>

          {/* KPI barlar */}
          {kpis.length > 0 && (
            <div
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 16,
                padding: 14,
                marginBottom: 4,
                boxShadow: "var(--shadow)",
                textAlign: "left",
              }}
            >
              {kpis.map((st) => (
                <div key={st.key} style={{ marginBottom: 11 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 12.5,
                      marginBottom: 4,
                    }}
                  >
                    <span
                      style={{
                        color: "var(--muted)",
                        fontWeight: 600,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <Icon name={kpiIcon(st.key)} color="var(--faint)" size={13} />
                      {st.label}
                    </span>
                    <b>{st.val}</b>
                  </div>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 999,
                      background: "var(--surface-2)",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${Math.max(0, Math.min(100, st.val))}%`,
                        borderRadius: 999,
                        background: barColor(st.val),
                        transition: "width .5s ease",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Ortga */}
          <button
            onClick={onBack}
            style={{
              width: "100%",
              marginTop: 14,
              border: "none",
              borderRadius: 14,
              background: "var(--sim)",
              color: "#fff",
              fontWeight: 800,
              fontSize: 14.5,
              padding: 14,
              cursor: "pointer",
              boxShadow: "0 8px 20px rgba(139,92,246,.32)",
            }}
          >
            {t(lang, "back_to_simulators")}
          </button>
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
