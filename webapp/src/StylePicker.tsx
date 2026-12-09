import { t } from "./i18n";
import type { Lang } from "./i18n";

/** Vizual uslublar (themes.css bilan bir xil id'lar). "dashboard" = mavjud dizayn. */
export const STYLE_IDS = [
  "dashboard",
  "swiss",
  "flat",
  "material",
  "editorial",
  "neo",
  "terminal",
  "glass",
  "neu",
  "clay",
  "aurora",
  "skeu",
] as const;
export type StyleId = (typeof STYLE_IDS)[number];

export function normStyle(v: unknown): StyleId {
  return (STYLE_IDS as readonly string[]).includes(v as string) ? (v as StyleId) : "dashboard";
}

interface Preview {
  name: string;
  bg: string;
  surface: string;
  accent: string;
  radius: number;
  border: string;
  shadow: string;
}
const PREVIEW: Record<StyleId, Preview> = {
  dashboard: {
    name: "Dashboard",
    bg: "#e8edf3",
    surface: "#ffffff",
    accent: "#2AABEE",
    radius: 8,
    border: "1px solid #e7ecf2",
    shadow: "0 4px 10px rgba(15,23,42,.10)",
  },
  swiss: {
    name: "Swiss",
    bg: "#ffffff",
    surface: "#ffffff",
    accent: "#d4000f",
    radius: 0,
    border: "1px solid #111",
    shadow: "none",
  },
  flat: {
    name: "Flat",
    bg: "#ecf0f1",
    surface: "#ffffff",
    accent: "#1f6fa8",
    radius: 4,
    border: "0",
    shadow: "none",
  },
  material: {
    name: "Material",
    bg: "#fef7ff",
    surface: "#ffffff",
    accent: "#6750a4",
    radius: 8,
    border: "0",
    shadow: "0 1px 3px 1px rgba(0,0,0,.18)",
  },
  editorial: {
    name: "Editorial",
    bg: "#f6f1e5",
    surface: "#fffdf6",
    accent: "#8c2f1b",
    radius: 1,
    border: "1px solid #cfc6b0",
    shadow: "none",
  },
  neo: {
    name: "Neo-brutalism",
    bg: "#fff4d6",
    surface: "#ffffff",
    accent: "#c1125a",
    radius: 0,
    border: "2px solid #000",
    shadow: "3px 3px 0 #000",
  },
  terminal: {
    name: "Terminal",
    bg: "#070b07",
    surface: "#0c130c",
    accent: "#3dff70",
    radius: 0,
    border: "1px solid #1f5a2c",
    shadow: "none",
  },
  glass: {
    name: "Glassmorphism",
    bg: "linear-gradient(135deg,#c7d2fe,#fbcfe8,#bae6fd)",
    surface: "rgba(255,255,255,.55)",
    accent: "#4338ca",
    radius: 10,
    border: "1px solid rgba(255,255,255,.8)",
    shadow: "0 4px 14px rgba(49,46,129,.2)",
  },
  neu: {
    name: "Neumorphism",
    bg: "#e0e5ec",
    surface: "#e0e5ec",
    accent: "#3050c8",
    radius: 11,
    border: "0",
    shadow: "4px 4px 8px #a3b1c6, -4px -4px 8px #fff",
  },
  clay: {
    name: "Claymorphism",
    bg: "linear-gradient(160deg,#efe7ff,#ffe4f1)",
    surface: "#ffffff",
    accent: "#6d28d9",
    radius: 14,
    border: "0",
    shadow: "inset 3px 3px 6px #fff, 5px 7px 13px rgba(109,40,217,.28)",
  },
  aurora: {
    name: "Aurora",
    bg: "radial-gradient(circle at 20% 20%,#2dd4bf88,transparent 55%),radial-gradient(circle at 90% 30%,#a78bfa99,transparent 55%),#e8f1fb",
    surface: "rgba(255,255,255,.7)",
    accent: "#0b6e6a",
    radius: 9,
    border: "1px solid #fff",
    shadow: "0 4px 12px rgba(14,116,144,.2)",
  },
  skeu: {
    name: "Skeuomorphism",
    bg: "linear-gradient(180deg,#d2d5da,#bfc3c9)",
    surface: "linear-gradient(180deg,#f7f8fa,#dfe2e6)",
    accent: "#0a58b3",
    radius: 6,
    border: "1px solid #8b9098",
    shadow: "inset 0 1px 0 #fff, 0 2px 4px rgba(0,0,0,.35)",
  },
};

export function StylePicker({
  lang,
  value,
  onSelect,
}: {
  lang: Lang;
  value: StyleId;
  onSelect: (s: StyleId) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={t(lang, "style_label")}
      style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}
    >
      {STYLE_IDS.map((id) => {
        const p = PREVIEW[id];
        const on = id === value;
        return (
          <button
            key={id}
            role="radio"
            aria-checked={on}
            onClick={() => onSelect(id)}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              alignItems: "stretch",
              padding: 6,
              cursor: "pointer",
              background: "var(--surface-2)",
              border: `2px solid ${on ? "var(--brand)" : "transparent"}`,
              borderRadius: 12,
              boxShadow: "none",
              fontFamily: "inherit",
            }}
          >
            <div
              style={{
                height: 46,
                borderRadius: 8,
                background: p.bg,
                display: "grid",
                placeItems: "center",
                overflow: "hidden",
                border: "1px solid rgba(128,128,128,.25)",
              }}
            >
              <div
                style={{
                  width: "64%",
                  height: 24,
                  background: p.surface,
                  border: p.border,
                  borderRadius: p.radius,
                  boxShadow: p.shadow,
                  display: "flex",
                  alignItems: "center",
                  padding: "0 5px",
                  gap: 4,
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 2,
                    background: p.accent,
                    flex: "none",
                  }}
                />
                <span
                  style={{
                    height: 4,
                    flex: 1,
                    borderRadius: 2,
                    background: "rgba(128,128,128,.45)",
                  }}
                />
              </div>
            </div>
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                lineHeight: 1.15,
                textAlign: "center",
                color: "var(--text)",
                overflowWrap: "anywhere",
              }}
            >
              {p.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}
