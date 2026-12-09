import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Icon } from "../icons";
import { t, type Lang } from "../i18n";
import { fmt, softColor } from "../theme";
import {
  getAdminAnalytics,
  getAdminPaymentRequests,
  getTests,
  getSimulators,
  getCourses,
  getMaterials,
  getLiveTests,
  adminListCollections,
} from "../api";
import type { AdminAnalytics, AdminPaymentRequest } from "../types";

/**
 * Admin dashboard — .dc.html spec `vals_admin` + `isAdmin` template (2113-2178) 1:1.
 * To'liq REAL ma'lumotga ulangan: KPI (getAdminAnalytics), boshqaruv plitkalari
 * kontent ro'yxatlari uzunligidan (getTests/getSimulators/...), to'lov navbati
 * badge'i getAdminPaymentRequests('pending')дан. So'nggi faoliyat — real to'lov
 * so'rovlaridan hosil qilinadi (soxta ma'lumot yo'q). Boshqaruv plitkalari →
 * admin-list(entity); to'lov karta → admin-payments.
 */

export type AdminEntity =
  "tests" | "sims" | "courses" | "materials" | "live" | "collections" | "announce" | "users";

export const ADMIN_ENTITIES: AdminEntity[] = [
  "tests",
  "sims",
  "courses",
  "materials",
  "live",
  "collections",
  "announce",
  "users",
];

export const ADMIN_META: Record<
  AdminEntity,
  { icon: string; color: string; labelKey: string; singularKey: string }
> = {
  tests: {
    icon: "tests",
    color: "#2AABEE",
    labelKey: "admin_e_tests",
    singularKey: "admin_s_tests",
  },
  sims: { icon: "sim", color: "#8b5cf6", labelKey: "admin_e_sims", singularKey: "admin_s_sims" },
  courses: {
    icon: "bookOpen",
    color: "#22c55e",
    labelKey: "admin_e_courses",
    singularKey: "admin_s_courses",
  },
  materials: {
    icon: "materials",
    color: "#14b8a6",
    labelKey: "admin_e_materials",
    singularKey: "admin_s_materials",
  },
  live: { icon: "radio2", color: "#ef4444", labelKey: "admin_e_live", singularKey: "admin_s_live" },
  collections: {
    icon: "layers",
    color: "#f97316",
    labelKey: "admin_e_collections",
    singularKey: "admin_s_collections",
  },
  announce: {
    icon: "bell",
    color: "#eab308",
    labelKey: "admin_e_announce",
    singularKey: "admin_s_announce",
  },
  users: {
    icon: "users",
    color: "#6366f1",
    labelKey: "admin_e_users",
    singularKey: "admin_s_users",
  },
};

export function tierLabel(tier: string): string {
  return (
    { demo: "Demo", free: "Bepul", standart: "Standart", pro: "Pro", premium: "Premium" }[tier] ||
    tier
  );
}
export function tierCol(tier: string): string {
  return (
    { demo: "#64748b", free: "#64748b", standart: "#2AABEE", pro: "#f59e0b", premium: "#f59e0b" }[
      tier
    ] || "#2AABEE"
  );
}

/** Real ISO → qisqa nisbiy vaqt (i18n bilan). */
function ago(iso: string, lang: Lang): string {
  const dt = new Date(iso).getTime();
  if (!dt) return "";
  const diff = Math.max(0, Date.now() - dt);
  const min = Math.floor(diff / 60000);
  if (min < 1) return t(lang, "admin_ago_now");
  if (min < 60) return `${min} ${t(lang, "admin_ago_min")}`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} ${t(lang, "admin_ago_hour")}`;
  return `${Math.floor(hr / 24)} ${t(lang, "admin_ago_day")}`;
}

const softBox = (color: string, size: number, r: number): CSSProperties => ({
  width: size,
  height: size,
  flex: "none",
  borderRadius: r,
  background: softColor(color, 0.13),
  display: "grid",
  placeItems: "center",
});

export function Admin({
  lang,
  onOpenList,
  onOpenPayments,
  onOpenPrize,
  onOpenTools,
}: {
  lang: Lang;
  onOpenList: (entity: AdminEntity) => void;
  onOpenPayments: () => void;
  onOpenPrize: () => void;
  onOpenTools?: () => void;
}) {
  const [stats, setStats] = useState<AdminAnalytics | null>(null);
  const [pending, setPending] = useState<AdminPaymentRequest[]>([]);
  const [recent, setRecent] = useState<AdminPaymentRequest[]>([]);
  const [counts, setCounts] = useState<Partial<Record<AdminEntity, number>>>({});
  const [err, setErr] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const [a, pend, all, tests, sims, courses, materials, live, collections] =
          await Promise.all([
            getAdminAnalytics(),
            getAdminPaymentRequests("pending").catch(() => [] as AdminPaymentRequest[]),
            getAdminPaymentRequests().catch(() => [] as AdminPaymentRequest[]),
            getTests(lang).catch(() => []),
            getSimulators(lang).catch(() => []),
            getCourses(lang).catch(() => []),
            getMaterials(lang).catch(() => []),
            getLiveTests(lang).catch(() => []),
            adminListCollections().catch(() => []),
          ]);
        setStats(a);
        setPending(pend);
        setRecent(all);
        setCounts({
          tests: tests.length,
          sims: sims.length,
          courses: courses.length,
          materials: materials.length,
          live: live.length,
          collections: collections.length,
          users: a.users.total,
        });
      } catch (e) {
        setErr((e as Error).message);
      }
    })();
  }, [lang]);

  if (err)
    return (
      <div
        style={{
          maxWidth: 560,
          margin: "0 auto",
          padding: "24px 16px",
          textAlign: "center",
          color: "var(--live)",
        }}
      >
        {err}
      </div>
    );
  if (!stats)
    return (
      <div
        style={{
          maxWidth: 560,
          margin: "0 auto",
          padding: "40px 16px",
          textAlign: "center",
          color: "var(--muted)",
        }}
      >
        {t(lang, "loading")}
      </div>
    );

  const kpis = [
    {
      label: t(lang, "admin_users"),
      value: fmt(stats.users.total),
      hint: `+${fmt(stats.users.premium)} ${t(lang, "admin_premium")}`,
      color: "#6366f1",
      icon: "users",
    },
    {
      label: t(lang, "admin_conversion"),
      value: `${stats.users.conversionPercent}%`,
      hint: t(lang, "admin_kpi_conv"),
      color: "#22c55e",
      icon: "trendUp",
    },
    {
      label: t(lang, "admin_revenue"),
      value: fmt(stats.payments.revenue),
      hint: t(lang, "sum_currency"),
      color: "#f59e0b",
      icon: "coins",
    },
    {
      label: t(lang, "admin_attempts"),
      value: fmt(stats.attempts.total),
      hint: `${stats.attempts.completionPercent}% ${t(lang, "admin_completed")}`,
      color: "#8b5cf6",
      icon: "activity",
    },
  ];

  const pendCount = pending.length;

  const usage: [string, number, string][] = [
    [t(lang, "admin_tests_count"), stats.moduleUsage.tests.started, "#2AABEE"],
    [t(lang, "admin_simulators_count"), stats.moduleUsage.simulators.started, "#8b5cf6"],
    [t(lang, "admin_lessons_count"), stats.moduleUsage.lessons.started, "#22c55e"],
    [t(lang, "admin_live_count"), stats.moduleUsage.live, "#ef4444"],
    [t(lang, "admin_duels_count"), stats.moduleUsage.duels, "#6366f1"],
  ];
  const maxU = Math.max(1, ...usage.map((u) => u[1]));

  const activity = recent.slice(0, 6).map((r) => {
    const st = r.status;
    const when = ago(r.reviewedAt || r.createdAt, lang);
    if (st === "approved")
      return {
        key: r.id,
        ic: "card",
        color: "#22c55e",
        text: `${t(lang, "admin_act_approved")} — ${r.tier} · ${fmt(r.amount)} ${t(lang, "sum_currency")}`,
        time: when,
      };
    if (st === "rejected")
      return {
        key: r.id,
        ic: "ban",
        color: "#ef4444",
        text: `${t(lang, "admin_act_rejected")} — ${r.userName}`,
        time: when,
      };
    return {
      key: r.id,
      ic: "coins",
      color: "#f59e0b",
      text: `${t(lang, "admin_act_new")} — ${r.userName} · ${r.tier}`,
      time: when,
    };
  });

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "8px 16px 96px" }}>
      {/* identity */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 13,
          background: "linear-gradient(135deg,#1e293b,#3b4a63)",
          borderRadius: 18,
          padding: "15px 16px",
          color: "#fff",
          boxShadow: "0 10px 26px rgba(30,41,59,.32)",
        }}
      >
        <div
          style={{
            width: 46,
            height: 46,
            flex: "none",
            borderRadius: 13,
            background: "rgba(255,255,255,.15)",
            display: "grid",
            placeItems: "center",
            fontWeight: 800,
            fontSize: 15,
          }}
        >
          <Icon name="shield" color="#fff" size={24} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15.5, fontWeight: 800, lineHeight: 1.15 }}>
            {t(lang, "admin_title")}
          </div>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              marginTop: 5,
              fontSize: 10.5,
              fontWeight: 750,
              background: "rgba(255,255,255,.16)",
              padding: "3px 9px",
              borderRadius: 999,
            }}
          >
            <Icon name="shield" color="#fff" size={12} />
            {t(lang, "admin_role")}
          </div>
        </div>
        <Icon name="gear" color="rgba(255,255,255,.5)" size={24} />
      </div>

      {/* KPI grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 9, marginTop: 13 }}>
        {kpis.map((k) => (
          <div
            key={k.label}
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 15,
              padding: 13,
              boxShadow: "var(--shadow)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <span style={softBox(k.color, 26, 8)}>
                <Icon name={k.icon} color={k.color} size={16} />
              </span>
              <span
                style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 600, lineHeight: 1.15 }}
              >
                {k.label}
              </span>
            </div>
            <div
              style={{
                fontSize: 21,
                fontWeight: 850,
                color: "var(--text)",
                marginTop: 9,
                lineHeight: 1,
              }}
            >
              {k.value}
            </div>
            <div style={{ fontSize: 10.5, color: k.color, fontWeight: 700, marginTop: 3 }}>
              {k.hint}
            </div>
          </div>
        ))}
      </div>

      {/* management tiles */}
      <div style={{ fontSize: 13, fontWeight: 800, margin: "19px 2px 10px", color: "var(--text)" }}>
        {t(lang, "admin_mgmt_title")}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 9 }}>
        {ADMIN_ENTITIES.map((e) => {
          const m = ADMIN_META[e];
          const common = {
            textAlign: "left" as const,
            border: "1px solid var(--border)",
            borderRadius: 16,
            background: "var(--surface)",
            padding: 13,
            boxShadow: "var(--shadow)",
            position: "relative" as const,
            fontFamily: "inherit",
          };
          return (
            <button key={e} onClick={() => onOpenList(e)} style={{ ...common, cursor: "pointer" }}>
              <span
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 11,
                  background: m.color,
                  display: "grid",
                  placeItems: "center",
                  boxShadow: `0 6px 14px ${softColor(m.color, 0.3)}`,
                }}
              >
                <Icon name={m.icon} color="#fff" size={20} />
              </span>
              <div
                style={{
                  fontSize: 22,
                  fontWeight: 850,
                  color: "var(--text)",
                  marginTop: 11,
                  lineHeight: 1,
                }}
              >
                {fmt(counts[e] ?? 0)}
              </div>
              <div style={{ fontSize: 12.5, color: "var(--muted)", fontWeight: 650, marginTop: 3 }}>
                {t(lang, m.labelKey)}
              </div>
            </button>
          );
        })}
      </div>

      {/* usage bars */}
      <div style={{ fontSize: 13, fontWeight: 800, margin: "19px 2px 10px", color: "var(--text)" }}>
        {t(lang, "admin_usage_title")}
      </div>
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 16,
          padding: "15px 14px 6px",
          boxShadow: "var(--shadow)",
        }}
      >
        {usage.map((u) => (
          <div key={u[0]} style={{ marginBottom: 11 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 12,
                marginBottom: 5,
              }}
            >
              <span style={{ color: "var(--muted)", fontWeight: 650 }}>{u[0]}</span>
              <b style={{ color: "var(--text)" }}>{fmt(u[1])}</b>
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
                  width: `${Math.round((u[1] / maxU) * 100)}%`,
                  background: u[2],
                  borderRadius: 999,
                  transition: "width .5s ease",
                }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* pending payments card */}
      <button
        onClick={onOpenPayments}
        style={{
          width: "100%",
          textAlign: "left",
          marginTop: 13,
          border: "1px solid var(--border)",
          borderRadius: 16,
          background: "var(--surface)",
          padding: 14,
          cursor: "pointer",
          boxShadow: "var(--shadow)",
          display: "flex",
          alignItems: "center",
          gap: 12,
          fontFamily: "inherit",
        }}
      >
        <span
          style={{
            width: 40,
            height: 40,
            flex: "none",
            borderRadius: 12,
            background: "linear-gradient(135deg,#0ea5e9,#2AABEE)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <Icon name="card" color="#fff" size={20} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text)" }}>
            {t(lang, "admin_queue")}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
            {pendCount} {t(lang, "admin_pend_word")}
          </div>
        </div>
        {pendCount > 0 && (
          <span
            style={{
              background: "var(--live)",
              color: "#fff",
              fontSize: 11,
              fontWeight: 800,
              minWidth: 20,
              height: 20,
              padding: "0 6px",
              borderRadius: 999,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {pendCount}
          </span>
        )}
        <span style={{ color: "var(--faint)", fontSize: 20 }}>›</span>
      </button>

      {/* haftalik mukofot (g'oliblar + sozlama) */}
      <button
        onClick={onOpenPrize}
        style={{
          width: "100%",
          textAlign: "left",
          marginTop: 10,
          border: "1px solid var(--border)",
          borderRadius: 16,
          background: "var(--surface)",
          padding: 14,
          cursor: "pointer",
          boxShadow: "var(--shadow)",
          display: "flex",
          alignItems: "center",
          gap: 12,
          fontFamily: "inherit",
        }}
      >
        <span
          style={{
            width: 40,
            height: 40,
            flex: "none",
            borderRadius: 12,
            background: "linear-gradient(135deg,#f59e0b,#ef4444)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <Icon name="trophy" color="#fff" size={20} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text)" }}>
            {t(lang, "admin_prize_title")}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
            {t(lang, "admin_prize_sub")}
          </div>
        </div>
        <span style={{ color: "var(--faint)", fontSize: 20 }}>›</span>
      </button>

      {onOpenTools && (
        <button
          onClick={onOpenTools}
          style={{
            width: "100%",
            textAlign: "left",
            marginTop: 10,
            border: "1px solid var(--border)",
            borderRadius: 16,
            background: "var(--surface)",
            padding: 14,
            cursor: "pointer",
            boxShadow: "var(--shadow)",
            display: "flex",
            alignItems: "center",
            gap: 12,
            fontFamily: "inherit",
          }}
        >
          <span
            style={{
              width: 40,
              height: 40,
              flex: "none",
              borderRadius: 12,
              background: "linear-gradient(135deg,#10b981,#06b6d4)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <Icon name="layers" color="#fff" size={20} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text)" }}>
              {t(lang, "at_title")}
            </div>
            <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
              {t(lang, "at_sub")}
            </div>
          </div>
          <span style={{ color: "var(--faint)", fontSize: 20 }}>›</span>
        </button>
      )}

      {/* recent activity (real payment events) */}
      {activity.length > 0 && (
        <>
          <div
            style={{ fontSize: 13, fontWeight: 800, margin: "19px 2px 10px", color: "var(--text)" }}
          >
            {t(lang, "admin_activity_title")}
          </div>
          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 16,
              padding: "6px 14px",
              boxShadow: "var(--shadow)",
            }}
          >
            {activity.map((ac, i) => (
              <div
                key={ac.key}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 11,
                  padding: "11px 0",
                  borderBottom: i === activity.length - 1 ? "none" : "1px solid var(--border-2)",
                }}
              >
                <span style={softBox(ac.color, 30, 9)}>
                  <Icon name={ac.ic} color={ac.color} size={15} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 12.5,
                      color: "var(--text)",
                      fontWeight: 600,
                      lineHeight: 1.4,
                    }}
                  >
                    {ac.text}
                  </div>
                  <div style={{ fontSize: 10.5, color: "var(--faint)", marginTop: 2 }}>
                    {ac.time}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
