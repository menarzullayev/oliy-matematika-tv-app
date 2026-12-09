import type { CSSProperties, ReactNode } from "react";
import { colors, grad, pill, radius, softColor, statTile } from "./theme";

/**
 * Malaka Pro dizayn primitivlari (presentatsion) — referens ekranlar asosida:
 * ProgressRing (doiraviy %), StatTiles (10/4/6/0), Badge (tier), Avatar.
 */

/** Doiraviy progress halqasi — natija ekranida katta foiz. */
export function ProgressRing({
  percent,
  size = 120,
  stroke = 10,
  accent,
  label,
}: {
  percent: number;
  size?: number;
  stroke?: number;
  accent?: string;
  label?: string;
}) {
  const p = Math.max(0, Math.min(100, percent));
  const color = accent ?? (p >= 60 ? colors.green : p >= 40 ? colors.gold : colors.live);
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const off = circ * (1 - p / 100);
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={softColor(color, 0.18)}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={off}
          style={{ transition: "stroke-dashoffset .6s ease" }}
        />
      </svg>
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <span style={{ fontSize: size * 0.28, fontWeight: 800, color, lineHeight: 1 }}>{p}%</span>
        {label && <span style={{ fontSize: 11, opacity: 0.6, marginTop: 2 }}>{label}</span>}
      </div>
    </div>
  );
}

export interface StatItem {
  label: string;
  value: number | string;
  accent: string;
}

/** Statistika plitkalari qatori (JAMI / TO'G'RI / XATO / ...). */
export function StatTiles({ items }: { items: StatItem[] }) {
  return (
    <div style={{ display: "flex", gap: 8, width: "100%" }}>
      {items.map((s) => (
        <div key={s.label} style={statTile(s.accent)}>
          <div style={{ fontSize: 22, fontWeight: 800, color: s.accent, lineHeight: 1.1 }}>
            {s.value}
          </div>
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              opacity: 0.65,
              textTransform: "uppercase",
              letterSpacing: 0.4,
            }}
          >
            {s.label}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Tier/status yorlig'i. */
export function Badge({ text, tone = "brand" }: { text: string; tone?: string }) {
  const map: Record<string, string> = {
    brand: colors.primary,
    pro: colors.purple,
    standart: colors.gold,
    free: colors.slate,
    live: colors.live,
    success: colors.green,
    locked: colors.purple,
  };
  return <span style={pill(map[tone] ?? colors.primary)}>{text}</span>;
}

/** Gradient avatar (bosh harf). */
export function Avatar({ name, size = 44 }: { name?: string; size?: number }) {
  const letter = (name?.trim()?.[0] ?? "🙂").toUpperCase();
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: radius.pill,
        background: grad("brand"),
        color: "#fff",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: size * 0.42,
        fontWeight: 700,
        flexShrink: 0,
      }}
    >
      {letter}
    </div>
  );
}

/** Gradient sarlavha-panel (ekran boshi). */
export function HeroHeader({
  title,
  subtitle,
  right,
  gradient = "brand",
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  gradient?: string;
}) {
  const wrap: CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: 16,
    borderRadius: radius.xl,
    background: grad(gradient),
    color: "#fff",
    marginBottom: 6,
  };
  return (
    <div style={wrap}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.2 }}>{title}</div>
        {subtitle && <div style={{ fontSize: 13, opacity: 0.9, marginTop: 2 }}>{subtitle}</div>}
      </div>
      {right && <div style={{ display: "flex", alignItems: "center", gap: 8 }}>{right}</div>}
    </div>
  );
}
