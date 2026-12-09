import { useEffect, useState, type CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { getMyDuels, type DuelHistory } from "../api";

/**
 * Duel intro — .dc.html spec `vals_duel_intro` / `isDuelIntro` (1478-1495) 1:1 restyle.
 * Immersive full-screen. Gradient (pushti→binafsha) hero karta: duel ikonka,
 * sarlavha, format tavsifi, 2 chip (5 savol · 8:00) va katta "Raqib topish" CTA.
 *
 * CTA `onStart()` App.tsx'да duel-search'ga o'tadi (real navbat + bot-fallback shu yerda).
 */

const fill: CSSProperties = {
  position: "fixed",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  background: "var(--canvas)",
  color: "var(--text)",
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};

export function DuelIntro({
  lang,
  onStart,
  onBack,
}: {
  lang: Lang;
  onStart: () => void | Promise<void>;
  onBack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<DuelHistory | null>(null); // [P20] tarix + win-rate

  useEffect(() => {
    let alive = true;
    void getMyDuels()
      .then((h) => alive && setHistory(h))
      .catch(() => alive && setHistory(null));
    return () => {
      alive = false;
    };
  }, []);

  async function start() {
    if (busy) return;
    setBusy(true);
    try {
      await onStart();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "12px 16px 40px" }}>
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

          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 22,
              padding: "26px 20px",
              boxShadow: "var(--shadow)",
              textAlign: "center",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "linear-gradient(150deg,rgba(236,72,153,.10),rgba(139,92,246,.10))",
                pointerEvents: "none",
              }}
            />
            <div
              style={{
                position: "relative",
                width: 82,
                height: 82,
                margin: "0 auto",
                borderRadius: 23,
                background: "linear-gradient(135deg,#ec4899,#8b5cf6)",
                display: "grid",
                placeItems: "center",
                boxShadow: "0 12px 28px rgba(139,92,246,.42)",
              }}
            >
              <Icon name="duel" color="#fff" size={34} />
            </div>
            <div style={{ position: "relative", fontSize: 24, fontWeight: 850, marginTop: 16 }}>
              {t(lang, "ia_duel_title")}
            </div>
            <p
              style={{
                position: "relative",
                fontSize: 14,
                lineHeight: 1.6,
                color: "var(--muted)",
                margin: "11px auto 0",
                maxWidth: 300,
              }}
            >
              {t(lang, "duel_intro_desc")}
            </p>
            <div
              style={{
                position: "relative",
                display: "flex",
                gap: 10,
                justifyContent: "center",
                marginTop: 17,
              }}
            >
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 700,
                  padding: "6px 14px",
                  borderRadius: 999,
                  background: "var(--surface-2)",
                  color: "var(--muted)",
                }}
              >
                <Icon name="help" color="var(--muted)" size={13} />
                {`5 ${t(lang, "duel_q_word")}`}
              </span>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 700,
                  padding: "6px 14px",
                  borderRadius: 999,
                  background: "var(--surface-2)",
                  color: "var(--muted)",
                }}
              >
                <Icon name="clock" color="var(--muted)" size={13} />
                {/* [P4] Real davomiylik: 5 savol × ~15s ≈ 1:15 (ilgari "8:00" yolg'on edi;
                    taymer dekorativ — avto-submit yo'q, faqat vizual sur'at ko'rsatkichi). */}
                ~1:15
              </span>
            </div>
            <button
              onClick={() => void start()}
              disabled={busy}
              style={{
                position: "relative",
                width: "100%",
                marginTop: 22,
                border: "none",
                borderRadius: 15,
                background: "linear-gradient(120deg,#ec4899,#8b5cf6)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 15.5,
                padding: 16,
                cursor: "pointer",
                opacity: busy ? 0.75 : 1,
                boxShadow: "0 10px 24px rgba(139,92,246,.36)",
              }}
            >
              {busy ? t(lang, "loading") : t(lang, "duel_find")}
            </button>
          </div>

          {/* [P20] Duel tarixi + win-rate (retention) */}
          {history && history.stats.total > 0 && (
            <div
              style={{
                marginTop: 16,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 16,
                padding: 14,
                boxShadow: "var(--shadow)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 10,
                }}
              >
                <span style={{ fontSize: 13.5, fontWeight: 800, color: "var(--text)" }}>
                  {t(lang, "duel_history")}
                </span>
                <span style={{ fontSize: 12, fontWeight: 800, color: "#8b5cf6" }}>
                  {t(lang, "duel_winrate", { n: String(history.stats.winRate) })}
                </span>
              </div>
              <div style={{ display: "flex", gap: 7, marginBottom: 10 }}>
                <span
                  style={{
                    flex: 1,
                    textAlign: "center",
                    background: "var(--correct-bg)",
                    borderRadius: 10,
                    padding: "6px 4px",
                    fontSize: 11.5,
                    fontWeight: 800,
                    color: "var(--green-d)",
                  }}
                >
                  {history.stats.wins} {t(lang, "duel_wins")}
                </span>
                <span
                  style={{
                    flex: 1,
                    textAlign: "center",
                    background: "var(--wrong-bg)",
                    borderRadius: 10,
                    padding: "6px 4px",
                    fontSize: 11.5,
                    fontWeight: 800,
                    color: "var(--live)",
                  }}
                >
                  {history.stats.losses} {t(lang, "duel_losses")}
                </span>
                <span
                  style={{
                    flex: 1,
                    textAlign: "center",
                    background: "var(--surface-2)",
                    borderRadius: 10,
                    padding: "6px 4px",
                    fontSize: 11.5,
                    fontWeight: 800,
                    color: "var(--muted)",
                  }}
                >
                  {history.stats.draws} {t(lang, "duel_draws")}
                </span>
              </div>
              {history.items.slice(0, 3).map((d) => (
                <div
                  key={d.duelId}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 9,
                    padding: "8px 0",
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <span
                    style={{
                      flex: "none",
                      width: 8,
                      height: 8,
                      borderRadius: 999,
                      background:
                        d.outcome === "win"
                          ? "var(--green, #22c55e)"
                          : d.outcome === "loss"
                            ? "var(--live, #ef4444)"
                            : "var(--muted)",
                    }}
                  />
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: 12.5,
                      color: "var(--text)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {d.opponentName}
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 800, color: "var(--muted)" }}>
                    {d.myScore}:{d.foeScore}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
