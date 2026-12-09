import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { adminCall } from "../api";

/**
 * Admin: imtihon savollari moderatsiyasi (F5), kutubxona moderatsiyasi (F6), tariflar va promolar (F3),
 * rasmiy resurslar ro'yxati (F9). Faqat server API'ni chaqiradi — RBAC/whitelist serverda majburlanadi.
 * Server xatolari toast orqali ko'rsatiladi (api.ts); bo'sh holatlar halol.
 */
type Tab = "exam" | "library" | "pricing" | "brand";

interface ExamRow {
  id: string;
  examName: string;
  text: string;
  status: string;
  createdAt: string;
}
interface LibRow {
  id: string;
  topic: string;
  statement: string;
  steps: string;
  finalAnswer: string;
  status: string;
}
interface PlanRow {
  id: string;
  code: string;
  kind: string;
  name: string;
  amount: number;
  durationDays: number | null;
  tier: string;
  status: string;
}
interface PromoRow {
  id: string;
  code: string;
  percentOff: number | null;
  amountOff: number | null;
  usedCount: number;
  maxUses: number | null;
  active: boolean;
}
interface BrandRow {
  id: string;
  kind: string;
  handle: string;
  title: string;
  active: boolean;
}

const card: CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: 14,
  padding: 12,
  marginBottom: 10,
  boxShadow: "var(--shadow)",
};
const inp: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  border: "1.5px solid var(--border)",
  borderRadius: 10,
  padding: 9,
  fontSize: 13.5,
  background: "var(--surface)",
  color: "var(--text)",
  marginBottom: 6,
};
const btn = (bg: string): CSSProperties => ({
  border: "none",
  borderRadius: 10,
  background: bg,
  color: "#fff",
  fontWeight: 800,
  fontSize: 13,
  padding: "8px 12px",
  cursor: "pointer",
});

function useList<T>(path: string) {
  const [rows, setRows] = useState<T[] | null>(null);
  const reload = useCallback(() => {
    adminCall<T[]>("GET", path)
      .then(setRows)
      .catch(() => setRows([]));
  }, [path]);
  useEffect(reload, [reload]);
  return [rows, reload] as const;
}

function Exam({ lang }: { lang: Lang }) {
  const [rows, reload] = useList<ExamRow>("/admin/exam-reports?status=pending");
  async function act(id: string, status: string) {
    try {
      await adminCall("PATCH", `/admin/exam-reports/${id}`, { status });
      reload();
    } catch {
      /* toast */
    }
  }
  return (
    <div>
      {rows && rows.length === 0 && <p style={{ color: "var(--muted)" }}>{t(lang, "at_empty")}</p>}
      {rows?.map((r) => (
        <div key={r.id} style={card}>
          <div style={{ fontSize: 12, color: "var(--muted)" }}>{r.examName}</div>
          <div style={{ whiteSpace: "pre-wrap", fontSize: 14, margin: "4px 0 8px" }}>{r.text}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button style={btn("#15803d")} onClick={() => void act(r.id, "approved")}>
              {t(lang, "at_approve")}
            </button>
            <button style={btn("#b91c1c")} onClick={() => void act(r.id, "rejected")}>
              {t(lang, "at_reject")}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function Library({ lang }: { lang: Lang }) {
  const [rows, reload] = useList<LibRow>("/admin/library/problems?status=pending");
  async function act(id: string, status: string) {
    try {
      await adminCall("PATCH", `/admin/library/problems/${id}`, { status });
      reload();
    } catch {
      /* toast */
    }
  }
  return (
    <div>
      {rows && rows.length === 0 && <p style={{ color: "var(--muted)" }}>{t(lang, "at_empty")}</p>}
      {rows?.map((r) => {
        let steps: string[] = [];
        try {
          steps = JSON.parse(r.steps) as string[];
        } catch {
          /* buzuq */
        }
        return (
          <div key={r.id} style={card}>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>{r.topic}</div>
            <div style={{ fontWeight: 700, margin: "4px 0" }}>{r.statement}</div>
            <ol style={{ paddingLeft: 18, fontSize: 13, margin: "4px 0" }}>
              {steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
            <div style={{ fontWeight: 800, marginBottom: 8 }}>= {r.finalAnswer}</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={btn("#15803d")} onClick={() => void act(r.id, "approved")}>
                {t(lang, "at_approve")}
              </button>
              <button style={btn("#b91c1c")} onClick={() => void act(r.id, "rejected")}>
                {t(lang, "at_reject")}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Pricing({ lang }: { lang: Lang }) {
  const [plans, reloadPlans] = useList<PlanRow>("/admin/pricing/plans");
  const [promos, reloadPromos] = useList<PromoRow>("/admin/pricing/promos");
  const [f, setF] = useState({
    code: "",
    name: "",
    kind: "subscription",
    amount: "",
    durationDays: "30",
    tier: "pro",
  });
  const [p, setP] = useState({ code: "", percentOff: "", maxUses: "" });

  async function createPlan() {
    try {
      await adminCall("POST", "/admin/pricing/plans", {
        code: f.code.trim(),
        name: f.name.trim(),
        kind: f.kind,
        tier: f.tier,
        amount: Number(f.amount),
        ...(f.kind === "freemium_gate"
          ? {}
          : { durationDays: f.durationDays ? Number(f.durationDays) : null }),
      });
      setF({ ...f, code: "", name: "", amount: "" });
      reloadPlans();
    } catch {
      /* toast */
    }
  }
  async function setStatus(code: string, status: string) {
    try {
      await adminCall("PATCH", `/admin/pricing/plans/${code}/status`, { status });
      reloadPlans();
    } catch {
      /* toast */
    }
  }
  async function createPromo() {
    try {
      await adminCall("POST", "/admin/pricing/promos", {
        code: p.code.trim(),
        percentOff: Number(p.percentOff),
        ...(p.maxUses ? { maxUses: Number(p.maxUses) } : {}),
      });
      setP({ code: "", percentOff: "", maxUses: "" });
      reloadPromos();
    } catch {
      /* toast */
    }
  }
  const next: Record<string, string[]> = {
    draft: ["active", "retired"],
    active: ["paused", "retired"],
    paused: ["active", "retired"],
    retired: [],
  };
  return (
    <div>
      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>{t(lang, "at_new_plan")}</div>
        <input
          style={inp}
          placeholder="code (pro-monthly)"
          value={f.code}
          onChange={(e) => setF({ ...f, code: e.target.value })}
        />
        <input
          style={inp}
          placeholder={t(lang, "at_name")}
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
        <div style={{ display: "flex", gap: 6 }}>
          <select style={inp} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="subscription">subscription</option>
            <option value="one_time">one_time</option>
            <option value="freemium_gate">freemium_gate</option>
          </select>
          <select style={inp} value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value })}>
            <option value="standart">standart</option>
            <option value="pro">pro</option>
            <option value="free">free</option>
          </select>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <input
            style={inp}
            inputMode="numeric"
            placeholder={t(lang, "at_amount")}
            value={f.amount}
            onChange={(e) => setF({ ...f, amount: e.target.value })}
          />
          <input
            style={inp}
            inputMode="numeric"
            placeholder={t(lang, "at_days")}
            value={f.durationDays}
            onChange={(e) => setF({ ...f, durationDays: e.target.value })}
          />
        </div>
        <button style={btn("var(--live)")} onClick={() => void createPlan()}>
          {t(lang, "at_create")}
        </button>
      </div>
      {plans?.map((r) => (
        <div key={r.id} style={card}>
          <b>{r.name}</b>{" "}
          <span style={{ color: "var(--muted)" }}>
            {r.code} · {r.kind} · {r.tier}
          </span>
          <div style={{ fontSize: 13, margin: "4px 0" }}>
            {r.amount.toLocaleString("ru-RU")} · {r.durationDays ?? "—"} · <b>{r.status}</b>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(next[r.status] ?? []).map((s) => (
              <button
                key={s}
                style={btn(s === "retired" ? "#b91c1c" : "#1a78ab")}
                onClick={() => void setStatus(r.code, s)}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div style={{ fontWeight: 800, margin: "16px 0 8px" }}>{t(lang, "at_promos")}</div>
      <div style={card}>
        <div style={{ display: "flex", gap: 6 }}>
          <input
            style={inp}
            placeholder="CODE"
            value={p.code}
            onChange={(e) => setP({ ...p, code: e.target.value })}
          />
          <input
            style={inp}
            inputMode="numeric"
            placeholder="%"
            value={p.percentOff}
            onChange={(e) => setP({ ...p, percentOff: e.target.value })}
          />
          <input
            style={inp}
            inputMode="numeric"
            placeholder={t(lang, "at_max_uses")}
            value={p.maxUses}
            onChange={(e) => setP({ ...p, maxUses: e.target.value })}
          />
        </div>
        <button style={btn("var(--live)")} onClick={() => void createPromo()}>
          {t(lang, "at_create")}
        </button>
      </div>
      {promos?.map((r) => (
        <div key={r.id} style={card}>
          <b>{r.code}</b> {r.percentOff ? `${r.percentOff}%` : `${r.amountOff}`} · {r.usedCount}/
          {r.maxUses ?? "∞"}
        </div>
      ))}
    </div>
  );
}

function Brand({ lang }: { lang: Lang }) {
  const [rows, reload] = useList<BrandRow>("/admin/brand/assets");
  const [f, setF] = useState({ kind: "channel", handle: "", title: "" });
  async function add() {
    try {
      await adminCall("POST", "/admin/brand/assets", {
        kind: f.kind,
        handle: f.handle.trim(),
        title: f.title.trim(),
      });
      setF({ ...f, handle: "", title: "" });
      reload();
    } catch {
      /* toast */
    }
  }
  async function toggle(r: BrandRow) {
    try {
      await adminCall("PATCH", `/admin/brand/assets/${r.id}`, { active: !r.active });
      reload();
    } catch {
      /* toast */
    }
  }
  return (
    <div>
      <div style={card}>
        <select style={inp} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
          <option value="channel">channel</option>
          <option value="group">group</option>
          <option value="bot">bot</option>
        </select>
        <input
          style={inp}
          placeholder="@username"
          value={f.handle}
          onChange={(e) => setF({ ...f, handle: e.target.value })}
        />
        <input
          style={inp}
          placeholder={t(lang, "at_name")}
          value={f.title}
          onChange={(e) => setF({ ...f, title: e.target.value })}
        />
        <button style={btn("var(--live)")} onClick={() => void add()}>
          {t(lang, "at_create")}
        </button>
      </div>
      {rows?.map((r) => (
        <div
          key={r.id}
          style={{
            ...card,
            display: "flex",
            alignItems: "center",
            gap: 8,
            opacity: r.active ? 1 : 0.5,
          }}
        >
          <div style={{ flex: 1 }}>
            <b>{r.title}</b>{" "}
            <span style={{ color: "var(--muted)" }}>
              @{r.handle} · {r.kind}
            </span>
          </div>
          <button style={btn(r.active ? "#b91c1c" : "#15803d")} onClick={() => void toggle(r)}>
            {r.active ? t(lang, "at_deactivate") : t(lang, "at_activate")}
          </button>
        </div>
      ))}
    </div>
  );
}

export function AdminTools({ lang }: { lang: Lang }) {
  const [tab, setTab] = useState<Tab>("exam");
  const tabs: { id: Tab; key: "tl_exam" | "tl_library" | "at_pricing" | "tl_official" }[] = [
    { id: "exam", key: "tl_exam" },
    { id: "library", key: "tl_library" },
    { id: "pricing", key: "at_pricing" },
    { id: "brand", key: "tl_official" },
  ];
  return (
    <div style={{ padding: "10px 16px 60px", maxWidth: 640, margin: "0 auto" }}>
      <div
        className="noscroll"
        style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 12 }}
      >
        {tabs.map((x) => (
          <button
            key={x.id}
            onClick={() => setTab(x.id)}
            style={{
              flex: "0 0 auto",
              border: "1.5px solid " + (tab === x.id ? "var(--live)" : "var(--border)"),
              background: tab === x.id ? "var(--surface-2)" : "var(--surface)",
              color: "var(--text)",
              borderRadius: 999,
              padding: "7px 12px",
              fontWeight: 700,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {t(lang, x.key)}
          </button>
        ))}
      </div>
      {tab === "exam" && <Exam lang={lang} />}
      {tab === "library" && <Library lang={lang} />}
      {tab === "pricing" && <Pricing lang={lang} />}
      {tab === "brand" && <Brand lang={lang} />}
    </div>
  );
}
