import { useEffect, useState, type CSSProperties } from "react";
import { t, type Lang } from "../i18n";
import {
  adminGetPrizeSettings,
  adminUpdatePrizeSettings,
  adminGetWinners,
  adminMarkWinner,
} from "../api";
import type { PrizeSettingsDto, WeeklyWinnerRow } from "../types";

/**
 * [admin] Haftalik mukofot boshqaruvi — sozlama (pul summasi + formula og'irliklari)
 * + g'oliblar snapshot'i (firibgarlik signallari bilan) + qo'lda payout nazorati
 * ("to'landi"/"rad"). Haqiqiy pul o'tkazish admin qo'lida (tizim faqat nazorat qiladi).
 */

const inp: CSSProperties = {
  width: "100%",
  border: "1px solid var(--border)",
  borderRadius: 9,
  background: "var(--surface)",
  color: "var(--text)",
  fontSize: 13,
  padding: "9px 10px",
  fontFamily: "inherit",
  boxSizing: "border-box",
};
const label: CSSProperties = {
  fontSize: 11.5,
  color: "var(--muted)",
  fontWeight: 700,
  marginBottom: 4,
  display: "block",
};

function money(n: number): string {
  return n.toLocaleString("ru-RU");
}

const NUM_FIELDS: { key: keyof PrizeSettingsDto; labelKey: string }[] = [
  { key: "prize1", labelKey: "admin_prize_p1" },
  { key: "prize2", labelKey: "admin_prize_p2" },
  { key: "prize3", labelKey: "admin_prize_p3" },
  { key: "refWeight", labelKey: "admin_prize_refw" },
  { key: "testWeight", labelKey: "admin_prize_testw" },
  { key: "refCapWeekly", labelKey: "admin_prize_refcap" },
  { key: "testCapWeekly", labelKey: "admin_prize_testcap" },
  { key: "activeTests", labelKey: "admin_prize_active" },
  { key: "passPercent", labelKey: "admin_prize_pass" },
];

export function AdminPrize({ lang }: { lang: Lang }) {
  const [settings, setSettings] = useState<PrizeSettingsDto | null>(null);
  const [winners, setWinners] = useState<WeeklyWinnerRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [tick, setTick] = useState(0);

  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(""), 2400);
  };

  useEffect(() => {
    let alive = true;
    void Promise.all([adminGetPrizeSettings(), adminGetWinners()])
      .then(([s, w]) => {
        if (!alive) return;
        setSettings(s);
        setWinners(w);
      })
      .catch(() => alive && flash(t(lang, "file_load_err")));
    return () => {
      alive = false;
    };
  }, [lang, tick]);

  async function save() {
    if (!settings || busy) return;
    setBusy(true);
    try {
      await adminUpdatePrizeSettings(settings);
      flash(t(lang, "admin_prize_saved"));
    } catch {
      flash(t(lang, "file_load_err"));
    } finally {
      setBusy(false);
    }
  }

  async function mark(id: string, status: "paid" | "rejected") {
    try {
      await adminMarkWinner(id, status);
      setTick((n) => n + 1);
    } catch {
      flash(t(lang, "file_load_err"));
    }
  }

  const statusColor: Record<string, string> = {
    pending: "#f59e0b",
    paid: "#16a34a",
    rejected: "#ef4444",
  };

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "8px 16px 96px" }}>
      {msg && (
        <div
          style={{
            position: "fixed",
            top: 12,
            left: "50%",
            transform: "translateX(-50%)",
            background: "var(--text)",
            color: "var(--canvas)",
            padding: "8px 16px",
            borderRadius: 10,
            fontSize: 12.5,
            fontWeight: 700,
            zIndex: 50,
          }}
        >
          {msg}
        </div>
      )}

      {/* Sozlama */}
      {settings && (
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: 14,
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ fontSize: 13.5, fontWeight: 800, marginBottom: 10 }}>
            {t(lang, "admin_prize_settings")}
          </div>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 9,
              marginBottom: 12,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
            />
            <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "admin_prize_enabled")}</span>
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 9 }}>
            {NUM_FIELDS.map((f) => (
              <div key={f.key}>
                <span style={label}>{t(lang, f.labelKey)}</span>
                <input
                  type="number"
                  value={settings[f.key] as number}
                  onChange={(e) => setSettings({ ...settings, [f.key]: Number(e.target.value) })}
                  style={inp}
                />
              </div>
            ))}
          </div>
          <button
            onClick={() => void save()}
            disabled={busy}
            style={{
              width: "100%",
              marginTop: 12,
              border: "none",
              borderRadius: 12,
              background: "var(--accent, #8b5cf6)",
              color: "#fff",
              fontWeight: 800,
              fontSize: 13.5,
              padding: 12,
              cursor: "pointer",
              opacity: busy ? 0.7 : 1,
            }}
          >
            {busy ? t(lang, "loading") : t(lang, "save")}
          </button>
        </div>
      )}

      {/* G'oliblar */}
      <div style={{ fontSize: 13, fontWeight: 800, margin: "18px 2px 10px" }}>
        {t(lang, "admin_prize_winners")}
      </div>
      {winners.length === 0 && (
        <div
          style={{ textAlign: "center", color: "var(--muted)", padding: "20px 0", fontSize: 12.5 }}
        >
          {t(lang, "admin_prize_no_winners")}
        </div>
      )}
      {winners.map((w) => (
        <div
          key={w.id}
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 13,
            padding: "11px 13px",
            marginBottom: 8,
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <span style={{ fontSize: 15, fontWeight: 800, flex: "none", width: 24 }}>
              {["🥇", "🥈", "🥉"][w.rank - 1] ?? w.rank}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 750,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {w.fullName}
              </div>
              <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 1 }}>
                {new Date(w.weekStart).toISOString().slice(0, 10)} ·{" "}
                {w.username ? "@" + w.username : "id" + w.telegramId}
              </div>
            </div>
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                color: statusColor[w.status] ?? "var(--muted)",
              }}
            >
              {t(lang, "admin_prize_status_" + w.status)}
            </span>
          </div>
          <div
            style={{
              display: "flex",
              gap: 8,
              marginTop: 8,
              fontSize: 11,
              color: "var(--muted)",
              flexWrap: "wrap",
            }}
          >
            <span>💰 {money(w.prizeAmount)} so'm</span>
            <span>·</span>
            <span>{w.score} ball</span>
            <span>·</span>
            <span>👥 {w.refCount} referal</span>
            <span>·</span>
            <span>📝 {w.testPoints}</span>
          </div>
          {w.status === "pending" && (
            <div style={{ display: "flex", gap: 8, marginTop: 9 }}>
              <button
                onClick={() => void mark(w.id, "paid")}
                style={{
                  flex: 1,
                  border: "none",
                  borderRadius: 10,
                  background: "#16a34a",
                  color: "#fff",
                  fontWeight: 750,
                  fontSize: 12,
                  padding: 9,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                ✓ {t(lang, "admin_prize_mark_paid")}
              </button>
              <button
                onClick={() => void mark(w.id, "rejected")}
                style={{
                  flex: 1,
                  border: "1px solid var(--border)",
                  borderRadius: 10,
                  background: "var(--surface-2)",
                  color: "#ef4444",
                  fontWeight: 750,
                  fontSize: 12,
                  padding: 9,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                ✕ {t(lang, "admin_prize_mark_reject")}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
