import { useState } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import type { SimulatorListItem, StatDef } from "../types";

/**
 * Simulyator intro — .dc.html spec `vals_sim_intro` / `isSimIntro` (727-760) 1:1.
 * Hero (soft→surface gradient, nom, tavsif, rang) + 3 stat plitka
 * (Vaziyat / Ko'rsatkich / Daraja) + ko'rsatkich chip'lari (sim.stats'дан) +
 * maslahat qutisi + katta "Boshlash" CTA.
 *
 * CTA `onStart()` App.tsx'да startSimulator chaqiradi va sim-run'ga o'tadi.
 * Immersive ekran — o'zining full-screen konteyneri + ortga tugmasi bor.
 */

const CHIP_PALETTE = ["#8b5cf6", "#14b8a6", "#f59e0b", "#2AABEE", "#ec4899", "#ef4444"];

function kpiIcon(key: string): string {
  const k = (key || "").toLowerCase();
  if (k.includes("edu") || k.includes("talim") || k.includes("ta’lim") || k.includes("sifat"))
    return "bookOpen";
  if (k.includes("team") || k.includes("jamoa") || k.includes("ruh")) return "users";
  if (k.includes("rep") || k.includes("obro")) return "star";
  if (k.includes("res") || k.includes("resurs")) return "box";
  return "activity";
}

export function SimIntro({
  lang,
  sim,
  onStart,
  onBack,
}: {
  lang: Lang;
  sim: SimulatorListItem;
  onStart: () => void | Promise<void>;
  onBack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const accent = sim.color ?? "#8b5cf6";
  const stats: StatDef[] = sim.stats ?? [];

  async function start() {
    if (busy) return;
    setBusy(true);
    try {
      await onStart();
    } finally {
      setBusy(false);
    }
  }

  const tiles = [
    { big: String(sim.situationCount), label: t(lang, "sim_tile_situations"), icon: "target" },
    { big: String(stats.length), label: t(lang, "sim_tile_indicators"), icon: "natijalar" },
    { big: "5", label: t(lang, "sim_tile_levels"), icon: "star" },
  ];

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
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 120px" }}>
          {/* Ortga */}
          <button
            onClick={onBack}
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

          {/* Hero */}
          <div
            style={{
              borderRadius: 20,
              padding: "22px 18px",
              background: `linear-gradient(135deg, ${softColor(accent, 0.16)}, var(--surface))`,
              border: "1px solid var(--border)",
              boxShadow: "var(--shadow)",
              animation: "mpRise .3s ease both",
            }}
          >
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 18,
                background: accent,
                display: "grid",
                placeItems: "center",
                boxShadow: "0 8px 22px rgba(0,0,0,.16)",
              }}
            >
              <Icon name="sim" color="#fff" size={32} />
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.15, marginTop: 14 }}>
              {sim.name}
            </div>
            {sim.description && (
              <div
                style={{ fontSize: 13.5, color: "var(--muted)", marginTop: 6, lineHeight: 1.45 }}
              >
                {sim.description}
              </div>
            )}
          </div>

          {/* Stat plitkalar */}
          <div
            style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 9, marginTop: 14 }}
          >
            {tiles.map((st) => (
              <div
                key={st.label}
                style={{
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: 14,
                  padding: "13px 8px",
                  textAlign: "center",
                  boxShadow: "var(--shadow)",
                }}
              >
                <div
                  style={{ height: 22, display: "flex", justifyContent: "center", marginBottom: 1 }}
                >
                  <Icon name={st.icon} color={accent} size={20} />
                </div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 3 }}>{st.big}</div>
                <div style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 600 }}>
                  {st.label}
                </div>
              </div>
            ))}
          </div>

          {/* Ko'rsatkichlar (chip) */}
          {stats.length > 0 && (
            <>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  color: "var(--muted)",
                  textTransform: "uppercase",
                  letterSpacing: ".4px",
                  margin: "20px 2px 10px",
                }}
              >
                {t(lang, "sim_indicators_hdr")}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {stats.map((d, i) => {
                  const col = d.color ?? CHIP_PALETTE[i % CHIP_PALETTE.length];
                  return (
                    <span
                      key={d.key}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 12,
                        fontWeight: 700,
                        padding: "7px 11px",
                        borderRadius: 999,
                        background: softColor(col, 0.14),
                        color: col,
                      }}
                    >
                      <Icon name={kpiIcon(d.key)} color={col} size={15} />
                      {d.label ?? d.key}
                    </span>
                  );
                })}
              </div>
            </>
          )}

          {/* Maslahat */}
          <div
            style={{
              display: "flex",
              gap: 10,
              background: "var(--surface-2)",
              borderRadius: 14,
              padding: "13px 14px",
              marginTop: 18,
            }}
          >
            <span style={{ fontSize: 18, flex: "none" }}>💡</span>
            <span style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.5 }}>
              {t(lang, "sim_intro_tip")}
            </span>
          </div>

          {/* CTA */}
          <button
            onClick={() => void start()}
            disabled={busy}
            style={{
              width: "100%",
              marginTop: 20,
              border: "none",
              borderRadius: 15,
              background: accent,
              color: "#fff",
              fontWeight: 800,
              fontSize: 15,
              padding: 16,
              cursor: "pointer",
              opacity: busy ? 0.7 : 1,
              boxShadow: "0 10px 24px rgba(0,0,0,.18)",
            }}
          >
            {busy ? t(lang, "loading") : `▶  ${t(lang, "sim_start_cta")}`}
          </button>
        </div>
      </div>
    </div>
  );
}
