import type { CSSProperties } from "react";
import type { UserDto } from "@malakapro/shared";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import type { SimulatorListItem } from "../types";

/**
 * Simulyatorlar ro'yxati — .dc.html spec `vals_sim_list` / `isSimList` (706-724) 1:1.
 * Rangli chap-aksent karta: 🎭 badge (soft rang), nom + lock, tavsif,
 * meta (N vaziyat · N ko'rsatkich · 5 daraja) + tier badge.
 *
 * Oqim o'zgarishi: karta bosilganda endi to'g'ridan-to'g'ri run emas —
 * `onOpen(sim)` intro ekranга o'tadi (App.tsx router). Premium-gating
 * user.isAdmin||isPremium (yoki isDemo/free bepul).
 */

function isAdmin(user: UserDto | null): boolean {
  return user?.role === "admin" || user?.role === "superadmin";
}

const TIER_COLOR: Record<string, string> = {
  free: "#64748b",
  standart: "#2AABEE",
  standard: "#2AABEE",
  pro: "#f59e0b",
  premium: "#f59e0b",
};

function tierColor(tier: string): string {
  return TIER_COLOR[tier?.toLowerCase()] ?? "#8b5cf6";
}

export function SimList({
  lang,
  user,
  simulators,
  onOpen,
}: {
  lang: Lang;
  user: UserDto | null;
  simulators: SimulatorListItem[];
  onOpen: (sim: SimulatorListItem) => void;
}) {
  const hasPremium = isAdmin(user) || user?.isPremium === true;

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "6px 16px 88px" }}>
      <p style={{ fontSize: 13, color: "var(--muted)", margin: "8px 2px 14px", fontWeight: 600 }}>
        🎭 {t(lang, "sim_list_sub")}
      </p>

      {simulators.length === 0 && (
        <p style={{ opacity: 0.6, textAlign: "center", padding: "24px 0" }}>
          {t(lang, "no_simulators")}
        </p>
      )}

      {simulators.map((s) => {
        const accent = s.color ?? "#8b5cf6";
        const locked = s.tier !== "free" && !s.isDemo && !hasPremium;
        const tc = tierColor(s.tier);
        const indicators = s.stats?.length || 4;
        const tierBadge = locked ? `💎 ${t(lang, "premium")}` : s.isDemo ? t(lang, "demo") : s.tier;
        const badgeColor = locked ? "#8b5cf6" : s.isDemo ? "#22c55e" : tc;

        return (
          <button
            key={s.id}
            onClick={() => onOpen(s)}
            style={{
              width: "100%",
              textAlign: "left",
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderLeft: `4px solid ${accent}`,
              borderRadius: 16,
              padding: 14,
              marginBottom: 10,
              display: "flex",
              gap: 12,
              cursor: "pointer",
              boxShadow: "var(--shadow)",
              animation: "mpRise .35s ease both",
            }}
          >
            <div
              style={{
                width: 46,
                height: 46,
                flex: "none",
                borderRadius: 13,
                background: softColor(accent, 0.14),
                display: "grid",
                placeItems: "center",
              }}
            >
              <Icon
                name={locked ? "lock" : "sim"}
                color={locked ? "var(--faint)" : accent}
                size={23}
              />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span
                  style={{
                    fontSize: 14.5,
                    fontWeight: 750,
                    color: "var(--text)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {s.name}
                </span>
                {locked && <span style={{ flex: "none" }}>🔒</span>}
              </div>
              {s.description && (
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2, lineHeight: 1.4 }}>
                  {s.description}
                </div>
              )}
              <div
                style={{
                  marginTop: 8,
                  display: "flex",
                  gap: 6,
                  alignItems: "center",
                  flexWrap: "wrap",
                }}
              >
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 800,
                    padding: "2px 9px",
                    borderRadius: 999,
                    textTransform: "uppercase",
                    letterSpacing: ".02em",
                    background: softColor(badgeColor, 0.14),
                    color: badgeColor,
                  }}
                >
                  {tierBadge}
                </span>
                <span style={{ fontSize: 11, color: "var(--muted)" }}>
                  {s.situationCount} {t(lang, "situations_count")} · {indicators}{" "}
                  {t(lang, "sim_tile_indicators").toLowerCase()} · {s.ranksCount}{" "}
                  {t(lang, "sim_tile_levels").toLowerCase()}
                </span>
              </div>
            </div>
            <Icon
              name="chevRight"
              color="var(--faint)"
              size={18}
              style={{ flex: "none", alignSelf: "center" } as CSSProperties}
            />
          </button>
        );
      })}
    </div>
  );
}
