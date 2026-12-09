import type { CSSProperties } from "react";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import type { DuelResult as DuelResultData } from "../types";
import { botOpponent, type DuelOpponent } from "./DuelSearch";

/**
 * Duel natijasi — .dc.html spec `vals_duel_result` / `isDuelResult` (1575-1601, 4101-4113)
 * 1:1 restyle. Immersive full-screen. G'alaba/mag'lubiyat/durrang verdикт (🏆/😔/🤝,
 * mpPop), ikki tomon ball (siz — server score1, raqib — server score2), g'alabada
 * konfetti (mpConf) + kat'iy CTA.
 *
 * Ball, natija (winner) VA raqib shaxsi SERVER'дан (finishDuel → DuelResult):
 * vsBot bo'lsa halol "bot" raqib, aks holda server user2.fullName — soxta shaxs YO'Q.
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

const CONFETTI_COLORS = ["#ec4899", "#8b5cf6", "#2AABEE", "#f59e0b", "#22c55e"];

export function DuelResult({
  lang,
  result,
  onBack,
  onRematch,
}: {
  lang: Lang;
  result: DuelResultData;
  onBack: () => void;
  onRematch?: () => void;
}) {
  const won = result.winner === "user1";
  const draw = result.winner === "draw";
  // Raqib SERVER'дан: vsBot → halol bot; aks holda user2.fullName (soxta shaxs yo'q).
  const foe: DuelOpponent = result.vsBot
    ? botOpponent(lang)
    : {
        name: result.user2?.fullName || t(lang, "duel_bot_name"),
        ini: (result.user2?.fullName?.trim()?.[0] ?? "?").toUpperCase(),
        av: "#6366f1",
      };

  const verdict = draw ? "🤝" : won ? "🏆" : "😔";
  const title = draw ? t(lang, "duel_draw") : won ? t(lang, "duel_win") : t(lang, "duel_lose");
  const titleColor = draw ? "var(--gold)" : won ? "var(--green-d)" : "var(--live)";

  return (
    <div style={fill}>
      {/* Konfetti (faqat g'alabada) */}
      {won && (
        <div style={{ position: "fixed", inset: 0, pointerEvents: "none", overflow: "hidden" }}>
          {Array.from({ length: 24 }).map((_, k) => (
            <span
              key={k}
              style={{
                position: "absolute",
                top: -12,
                left: `${(k * 37) % 100}%`,
                width: 8,
                height: 12,
                borderRadius: 2,
                background: CONFETTI_COLORS[k % CONFETTI_COLORS.length],
                animation: `mpConf ${1.6 + (k % 5) * 0.35}s ${(k % 7) * 0.14}s ease-in forwards`,
              }}
            />
          ))}
        </div>
      )}

      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div
          style={{
            maxWidth: 640,
            margin: "0 auto",
            padding: "18px 16px 40px",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: 60, animation: "mpPop .5s ease both", lineHeight: 1 }}>
            {verdict}
          </div>
          <div style={{ fontSize: 26, fontWeight: 850, color: titleColor, marginTop: 8 }}>
            {title}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 16,
              justifyContent: "center",
              marginTop: 20,
            }}
          >
            {/* Siz */}
            <div style={{ textAlign: "center" }}>
              <div
                style={{
                  width: 58,
                  height: 58,
                  borderRadius: "50%",
                  background: "#2AABEE",
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 800,
                  fontSize: 17,
                  margin: "0 auto",
                }}
              >
                {t(lang, "duel_siz")}
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>
                {t(lang, "duel_siz")}
              </div>
              <div style={{ fontSize: 26, fontWeight: 850, color: "var(--brand)" }}>
                {result.score1}
              </div>
            </div>

            <div style={{ fontSize: 16, fontWeight: 800, color: "var(--muted)" }}>—</div>

            {/* Raqib */}
            <div style={{ textAlign: "center" }}>
              <div
                style={{
                  width: 58,
                  height: 58,
                  borderRadius: "50%",
                  background: foe.av,
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 800,
                  fontSize: 17,
                  margin: "0 auto",
                }}
              >
                {foe.ini}
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--muted)",
                  marginTop: 6,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: 100,
                }}
              >
                {foe.name}
              </div>
              <div style={{ fontSize: 26, fontWeight: 850, color: "#8b5cf6" }}>{result.score2}</div>
            </div>
          </div>

          {/* [P20] Retention: "Yana o'ynash" (rematch) — asosiy CTA */}
          {onRematch && (
            <button
              onClick={onRematch}
              style={{
                width: "100%",
                marginTop: 26,
                border: "none",
                borderRadius: 14,
                background: "linear-gradient(120deg,#ec4899,#8b5cf6)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 15,
                padding: 15,
                cursor: "pointer",
                boxShadow: "0 8px 20px rgba(139,92,246,.32)",
                fontFamily: "inherit",
              }}
            >
              {t(lang, "duel_rematch")}
            </button>
          )}
          <button
            onClick={onBack}
            style={{
              width: "100%",
              marginTop: onRematch ? 10 : 26,
              border: "none",
              borderRadius: 14,
              background: onRematch
                ? "var(--surface-2)"
                : "linear-gradient(120deg,#ec4899,#8b5cf6)",
              color: onRematch ? "var(--text)" : "#fff",
              fontWeight: onRematch ? 700 : 800,
              fontSize: onRematch ? 14 : 15,
              padding: onRematch ? 13 : 15,
              cursor: "pointer",
              boxShadow: onRematch ? "none" : "0 8px 20px rgba(139,92,246,.32)",
              fontFamily: "inherit",
            }}
          >
            {t(lang, "back")}
          </button>
        </div>
      </div>
    </div>
  );
}
