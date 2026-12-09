import type { CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import type { PsychoFinishResult, StatDef } from "../types";

/**
 * [psycho] Arxetip natija — BALL/DARAJA yo'q. Arxetip kartasi (emoji/nom/tavsif),
 * "kuchli tomonlar" + "rivoj uchun", va neytral profil-taqsimoti (max'ga
 * normalizatsiyalangan barlar — xom ball ko'rsatilmaydi). Halollik izohi majburiy:
 * bu ilmiy tashxis emas, mulohaza uchun.
 */

const card: CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: 16,
  padding: 14,
  margin: "14px 0 0",
  boxShadow: "var(--shadow)",
};
function cardHead(color: string): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12.5,
    fontWeight: 800,
    color,
    marginBottom: 7,
  };
}
const ctaBtn: CSSProperties = {
  width: "100%",
  border: "none",
  borderRadius: 14,
  fontWeight: 800,
  fontSize: 14.5,
  padding: 14,
  cursor: "pointer",
};

export function PsychoResult({
  lang,
  result,
  onReplay,
  onBack,
}: {
  lang: Lang;
  result: PsychoFinishResult;
  onReplay: () => void;
  onBack: () => void;
}) {
  const statDefs: StatDef[] = result.statDefs ?? [];
  const traits = result.traits ?? {};
  const max = Math.max(1, ...Object.values(traits).map((v) => (typeof v === "number" ? v : 0)));
  const bars = statDefs
    .map((d) => ({
      key: d.key,
      label: d.label ?? d.key,
      color: d.color ?? "#8b5cf6",
      val: traits[d.key] ?? 0,
      pct: Math.round(((traits[d.key] ?? 0) / max) * 100),
    }))
    .sort((x, y) => y.val - x.val);
  const a = result.archetype;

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
          {/* Arxetip hero */}
          <div
            style={{ fontSize: 70, marginTop: 14, animation: "mpPop .5s ease both", lineHeight: 1 }}
          >
            {a?.emoji ?? "🧭"}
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
            {t(lang, "psycho_your_archetype")}
          </div>
          <div style={{ fontSize: 26, fontWeight: 850, marginTop: 2 }}>{a?.name ?? "—"}</div>
          {a?.desc && (
            <p
              style={{
                fontSize: 13.5,
                color: "var(--muted)",
                marginTop: 8,
                lineHeight: 1.55,
                maxWidth: 360,
                marginLeft: "auto",
                marginRight: "auto",
              }}
            >
              {a.desc}
            </p>
          )}

          {/* Kuchli tomonlar */}
          {a?.strengths && (
            <div style={{ ...card, textAlign: "left", borderLeft: "4px solid #16a34a" }}>
              <div style={cardHead("#16a34a")}>
                <Icon name="star" color="#16a34a" size={15} />
                {t(lang, "psycho_strengths")}
              </div>
              <div style={{ fontSize: 13, color: "var(--text)", lineHeight: 1.5 }}>
                {a.strengths}
              </div>
            </div>
          )}

          {/* Rivoj uchun */}
          {a?.growth && (
            <div style={{ ...card, textAlign: "left", borderLeft: "4px solid #f59e0b" }}>
              <div style={cardHead("#f59e0b")}>
                <Icon name="trendUp" color="#f59e0b" size={15} />
                {t(lang, "psycho_growth")}
              </div>
              <div style={{ fontSize: 13, color: "var(--text)", lineHeight: 1.5 }}>{a.growth}</div>
            </div>
          )}

          {/* Profil taqsimoti — neytral (xom ball emas, nisbiy barlar) */}
          {bars.length > 0 && (
            <div style={{ ...card, textAlign: "left" }}>
              <div
                style={{ fontSize: 12.5, fontWeight: 800, color: "var(--muted)", marginBottom: 10 }}
              >
                {t(lang, "psycho_your_profile")}
              </div>
              {bars.map((b) => (
                <div key={b.key} style={{ marginBottom: 11 }}>
                  <div
                    style={{
                      fontSize: 12.5,
                      color: "var(--muted)",
                      fontWeight: 600,
                      marginBottom: 4,
                    }}
                  >
                    {b.label}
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
                        width: `${b.pct}%`,
                        borderRadius: 999,
                        background: b.color,
                        transition: "width .5s ease",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 12, lineHeight: 1.5 }}>
            {t(lang, "psycho_disclaimer")}
          </p>

          <button
            onClick={onReplay}
            style={{
              ...ctaBtn,
              background: "var(--surface)",
              color: "var(--text)",
              border: "1px solid var(--border)",
              marginTop: 16,
            }}
          >
            {t(lang, "psycho_replay")}
          </button>
          <button
            onClick={onBack}
            style={{
              ...ctaBtn,
              background: "#8b5cf6",
              color: "#fff",
              marginTop: 10,
              boxShadow: "0 8px 20px rgba(139,92,246,.32)",
            }}
          >
            {t(lang, "psycho_back")}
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
