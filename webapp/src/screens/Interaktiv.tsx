import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";

/**
 * Interaktiv HUB — .dc.html spec `vals_interaktiv` / `isInteraktiv` (1299-1319, 4050-4058)
 * 1:1 restyle. Root tab (Shell ichida — immersive EMAS). Uch gradient karta:
 * Duel (real vaqt) / Kurslar (N modul) / Simulyatorlar (N modul) — har biri
 * soft rang qatlam + gradient ikonka-badge + sarlavha/tavsif + sanoq badge + chevron.
 *
 * `onGoDuel` → duel-intro, `onGoCourses` → course-list, `onGoSim` → sim-list (App router).
 */

interface IaCard {
  key: string;
  title: string;
  desc: string;
  icon: string;
  grad: string;
  soft: string;
  badge: string;
  badgeCol: string;
  badgeBg: string;
  onOpen: () => void;
}

export function Interaktiv({
  lang,
  onGoCourses,
  onGoSim,
  onGoDuel,
  onGoPsycho,
  onGoTools,
  coursesCount = 0,
  simsCount = 0,
}: {
  lang: Lang;
  onGoCourses: () => void;
  onGoSim: () => void;
  onGoDuel: () => void;
  onGoPsycho: () => void;
  onGoTools?: () => void;
  coursesCount?: number;
  simsCount?: number;
}) {
  const cards: IaCard[] = [
    {
      key: "duel",
      title: t(lang, "ia_duel_title"),
      desc: t(lang, "ia_duel_desc"),
      icon: "duel",
      grad: "linear-gradient(135deg,#ec4899,#8b5cf6)",
      soft: softColor("#8b5cf6", 0.09),
      badge: t(lang, "ia_realtime"),
      badgeCol: "#db2777",
      badgeBg: softColor("#ec4899", 0.15),
      onOpen: onGoDuel,
    },
    {
      key: "courses",
      title: t(lang, "ia_courses_title"),
      desc: t(lang, "ia_courses_desc"),
      icon: "courses",
      grad: "linear-gradient(135deg,#2AABEE,#3b82f6)",
      soft: softColor("#2AABEE", 0.09),
      badge: `${coursesCount} ${t(lang, "ia_modul")}`,
      badgeCol: "#1f8fca",
      badgeBg: softColor("#2AABEE", 0.15),
      onOpen: onGoCourses,
    },
    {
      key: "sim",
      title: t(lang, "ia_sim_title"),
      desc: t(lang, "ia_sim_desc"),
      icon: "sim",
      grad: "linear-gradient(135deg,#8b5cf6,#6366f1)",
      soft: softColor("#8b5cf6", 0.09),
      badge: `${simsCount} ${t(lang, "ia_modul")}`,
      badgeCol: "#7c3aed",
      badgeBg: softColor("#8b5cf6", 0.15),
      onOpen: onGoSim,
    },
    {
      key: "psycho",
      title: t(lang, "ia_psycho_title"),
      desc: t(lang, "ia_psycho_desc"),
      icon: "sparkle",
      grad: "linear-gradient(135deg,#a855f7,#ec4899)",
      soft: softColor("#a855f7", 0.09),
      badge: t(lang, "ia_psycho_badge"),
      badgeCol: "#9333ea",
      badgeBg: softColor("#a855f7", 0.15),
      onOpen: onGoPsycho,
    },
    ...(onGoTools
      ? [
          {
            key: "tools",
            title: t(lang, "tl_title"),
            desc: t(lang, "tl_hub_desc"),
            icon: "sparkle",
            grad: "linear-gradient(135deg,#10b981,#06b6d4)",
            soft: softColor("#10b981", 0.09),
            badge: t(lang, "tl_solver"),
            badgeCol: "#059669",
            badgeBg: softColor("#10b981", 0.15),
            onOpen: onGoTools,
          },
        ]
      : []),
  ];

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 88px" }}>
      {cards.map((c) => (
        <button
          key={c.key}
          onClick={c.onOpen}
          style={{
            width: "100%",
            textAlign: "left",
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 20,
            padding: 16,
            marginBottom: 13,
            display: "flex",
            alignItems: "center",
            gap: 14,
            cursor: "pointer",
            boxShadow: "var(--shadow)",
            position: "relative",
            overflow: "hidden",
            animation: "mpRise .35s ease both",
          }}
        >
          <div
            style={{ position: "absolute", inset: 0, background: c.soft, pointerEvents: "none" }}
          />
          <div
            style={{
              position: "relative",
              width: 54,
              height: 54,
              flex: "none",
              borderRadius: 16,
              background: c.grad,
              display: "grid",
              placeItems: "center",
              boxShadow: "0 8px 18px rgba(0,0,0,.16)",
            }}
          >
            <Icon name={c.icon} color="#fff" size={26} />
          </div>
          <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16.5, fontWeight: 800 }}>{c.title}</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 3, lineHeight: 1.4 }}>
              {c.desc}
            </div>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                marginTop: 9,
                fontSize: 11,
                fontWeight: 800,
                padding: "3px 10px",
                borderRadius: 999,
                background: c.badgeBg,
                color: c.badgeCol,
              }}
            >
              {c.badge}
            </span>
          </div>
          <Icon
            name="chevRight"
            color="var(--faint)"
            size={20}
            style={{ position: "relative", flex: "none" }}
          />
        </button>
      ))}
    </div>
  );
}
