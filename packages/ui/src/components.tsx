import type { CSSProperties, ReactNode } from "react";
import { colors, radius, space, font } from "./tokens";

/** Ekran konteyner — markazlashgan, mobil kenglik (Telegram Mini App). */
export function Screen({ children, center }: { children: ReactNode; center?: boolean }) {
  const base: CSSProperties = {
    fontFamily: font.family,
    color: colors.text,
    padding: space.xl,
    maxWidth: 520,
    margin: "0 auto",
    minHeight: "100vh",
    boxSizing: "border-box",
  };
  const centered: CSSProperties = center
    ? {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        gap: space.sm,
      }
    : {};
  return <div style={{ ...base, ...centered }}>{children}</div>;
}

/** Sarlavha + izoh (ekran boshi). */
export function AppHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div style={{ marginBottom: space.lg }}>
      <h2 style={{ margin: 0, fontSize: font.xl }}>{title}</h2>
      {subtitle && <p style={{ margin: 0, opacity: 0.6, fontSize: font.sm }}>{subtitle}</p>}
    </div>
  );
}

export type ButtonVariant = "primary" | "secondary" | "ghost";
/** Asosiy tugma. variant: primary | secondary | ghost; color — brend rangini almashtirish. */
export function Button({
  children,
  onClick,
  variant = "primary",
  color = colors.primary,
  fullWidth,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  color?: string;
  fullWidth?: boolean;
  disabled?: boolean;
}) {
  const styles: Record<ButtonVariant, CSSProperties> = {
    primary: { background: color, color: "#fff", border: "none" },
    secondary: { background: colors.surfaceAlt, color: colors.text, border: "none" },
    ghost: { background: "transparent", color, border: `1px solid ${colors.border}` },
  };
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        padding: "12px 20px",
        borderRadius: radius.md,
        fontWeight: 600,
        fontSize: font.base,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.5 : 1,
        width: fullWidth ? "100%" : undefined,
        ...styles[variant],
      }}
    >
      {children}
    </button>
  );
}

/** Bosiladigan karta (test, kurs, material ro'yxati elementi). */
export function Card({
  title,
  subtitle,
  onClick,
  accent,
}: {
  title: string;
  subtitle?: string;
  onClick?: () => void;
  accent?: string;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 2,
        width: "100%",
        textAlign: "left",
        padding: "12px 14px",
        margin: "6px 0",
        border: `1px solid ${colors.border}`,
        borderLeft: accent ? `4px solid ${accent}` : `1px solid ${colors.border}`,
        borderRadius: radius.md,
        background: colors.surface,
        cursor: "pointer",
        fontSize: font.base,
      }}
    >
      <b>{title}</b>
      {subtitle && <span style={{ opacity: 0.6, fontSize: font.sm }}>{subtitle}</span>}
    </button>
  );
}

export type OptionState = "default" | "correct" | "wrong" | "disabled";
/** Test javob varianti tugmasi — holat bo'yicha rangi. */
export function OptionButton({
  children,
  state = "default",
  onClick,
}: {
  children: ReactNode;
  state?: OptionState;
  onClick?: () => void;
}) {
  const map: Record<OptionState, CSSProperties> = {
    default: { border: `1px solid ${colors.border}`, background: colors.surface },
    correct: {
      border: `1px solid ${colors.green}`,
      background: "#f0fdf4",
      color: colors.greenDark,
    },
    wrong: { border: `1px solid ${colors.live}`, background: "#fef2f2", color: colors.live },
    disabled: {
      border: `1px solid ${colors.border}`,
      background: colors.surfaceSoft,
      opacity: 0.6,
    },
  };
  return (
    <button
      onClick={onClick}
      disabled={state !== "default"}
      style={{
        width: "100%",
        textAlign: "left",
        padding: "12px 14px",
        margin: "6px 0",
        borderRadius: radius.md,
        cursor: state === "default" ? "pointer" : "default",
        fontSize: font.base,
        ...map[state],
      }}
    >
      {children}
    </button>
  );
}

export type BadgeTone = "primary" | "gold" | "green" | "muted" | "live";
/** Kichik yorliq (tarif / holat). */
export function Badge({ label, tone = "muted" }: { label: string; tone?: BadgeTone }) {
  const bg: Record<BadgeTone, string> = {
    primary: colors.primary,
    gold: colors.gold,
    green: colors.green,
    muted: colors.slate,
    live: colors.live,
  };
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 10px",
        borderRadius: radius.pill,
        background: bg[tone],
        color: "#fff",
        fontSize: font.sm,
        fontWeight: 600,
      }}
    >
      {label}
    </span>
  );
}

/** Katta raqam + izoh (natija ekrani). */
export function Stat({
  value,
  label,
  color = colors.primary,
}: {
  value: string | number;
  label: string;
  color?: string;
}) {
  return (
    <div style={{ textAlign: "center" }}>
      <div style={{ fontSize: 48, fontWeight: 700, color }}>{value}</div>
      <div style={{ opacity: 0.6, fontSize: font.sm }}>{label}</div>
    </div>
  );
}

/** Dumaloq ikonka tugma. */
export function IconButton({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        border: `1px solid ${colors.border}`,
        borderRadius: radius.pill,
        background: colors.surface,
        width: 40,
        height: 40,
        fontSize: 18,
        cursor: "pointer",
      }}
    >
      {children}
    </button>
  );
}
