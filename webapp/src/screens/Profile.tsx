import { useEffect, useState, type CSSProperties } from "react";
import type { UserDto } from "@malakapro/shared";
import {
  getUserStats,
  getReferral,
  claimReferral,
  getMyRank,
  getNotifyPref,
  setNotifyPref,
} from "../api";
import type { ProfileStats, ReferralInfo } from "../types";
import { t, LANGS, type Lang } from "../i18n";
import { Icon } from "../icons";
import { StylePicker, type StyleId } from "../StylePicker";

/**
 * Profile — spec `vals_profile` (1986-2110) 1:1: identity (avatar/initials + name/role + ID),
 * umumiy statistika, rekord natija, daraja halqasi + nishonlar, referral (copy + claim),
 * sozlamalar (sertifikat/premium/admin), ko'rinish (tema + zichlik), til pill'lar.
 * Server: getUserStats, getReferral, claimReferral, getLeaderboard (rank). Daraja stats'дан hisoblanadi.
 */

function initialsOf(name?: string): string {
  const s = (name ?? "").trim();
  if (!s) return "🙂";
  const parts = s.split(/\s+/).filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((p) => p[0])
      .join("") || s[0]
  ).toUpperCase();
}
function roleLabel(lang: Lang, role?: string): string {
  if (role === "admin") return t(lang, "role_admin");
  if (role === "superadmin") return t(lang, "role_superadmin");
  return t(lang, "role_user");
}

const cardBase: CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: 16,
  padding: 15,
  boxShadow: "var(--shadow)",
};

/** Umumiy statistika kartasi — Natijalar `statistics` segmenti bilan bo'lishiladi (DRY). */
export function StatsCard({ lang, stats }: { lang: Lang; stats: ProfileStats }) {
  return (
    <div style={cardBase}>
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 800,
          letterSpacing: 0.6,
          color: "var(--muted)",
          marginBottom: 12,
        }}
      >
        {t(lang, "overall_stats")}
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr 1fr",
          gap: 10,
          textAlign: "center",
        }}
      >
        <div>
          <div style={{ fontSize: 21, fontWeight: 800, color: "var(--brand)" }}>
            {stats.testsCompleted}
          </div>
          <div
            style={{
              fontSize: 9,
              color: "var(--muted)",
              letterSpacing: 0.3,
              textTransform: "uppercase",
            }}
          >
            {t(lang, "stat_tests")}
          </div>
        </div>
        <div>
          <div style={{ fontSize: 21, fontWeight: 800, color: "var(--sim)" }}>
            {stats.avgPercent}%
          </div>
          <div
            style={{
              fontSize: 9,
              color: "var(--muted)",
              letterSpacing: 0.3,
              textTransform: "uppercase",
            }}
          >
            {t(lang, "stat_avg")}
          </div>
        </div>
        <div>
          <div style={{ fontSize: 21, fontWeight: 800, color: "var(--green)" }}>
            {stats.bestPercent}%
          </div>
          <div
            style={{
              fontSize: 9,
              color: "var(--muted)",
              letterSpacing: 0.3,
              textTransform: "uppercase",
            }}
          >
            {t(lang, "stat_best")}
          </div>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 11.5,
          margin: "15px 0 6px",
        }}
      >
        <span style={{ color: "var(--muted)" }}>{t(lang, "avg_accuracy")}</span>
        <b>{stats.avgPercent}%</b>
      </div>
      <div
        style={{ height: 8, borderRadius: 999, background: "var(--surface-2)", overflow: "hidden" }}
      >
        <div
          style={{
            height: "100%",
            width: `${stats.avgPercent}%`,
            background: "linear-gradient(90deg,#22c55e,#16a34a)",
            borderRadius: 999,
          }}
        />
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr 1fr",
          gap: 10,
          textAlign: "center",
          marginTop: 15,
        }}
      >
        <div>
          <div style={{ fontSize: 16, fontWeight: 800, color: "var(--sim)" }}>
            {stats.simulatorsCompleted}
          </div>
          <div style={{ fontSize: 9, color: "var(--muted)" }}>{t(lang, "stat_simulators")}</div>
        </div>
        <div>
          <div style={{ fontSize: 16, fontWeight: 800, color: "var(--course)" }}>
            {stats.lessonsCompleted}
          </div>
          <div style={{ fontSize: 9, color: "var(--muted)" }}>{t(lang, "stat_lessons")}</div>
        </div>
        <div>
          <div style={{ fontSize: 16, fontWeight: 800, color: "var(--cert)" }}>
            {stats.certificates}
          </div>
          <div style={{ fontSize: 9, color: "var(--muted)" }}>{t(lang, "stat_certificates")}</div>
        </div>
      </div>
    </div>
  );
}

function Toggle({
  options,
  value,
  onSelect,
}: {
  options: { key: string; label: string }[];
  value: string;
  onSelect: (k: string) => void;
}) {
  return (
    <div
      style={{
        display: "flex",
        gap: 6,
        background: "var(--surface-2)",
        borderRadius: 11,
        padding: 4,
      }}
    >
      {options.map((o) => {
        const on = o.key === value;
        return (
          <button
            key={o.key}
            onClick={() => onSelect(o.key)}
            style={{
              flex: 1,
              border: "none",
              borderRadius: 8,
              padding: "8px 6px",
              fontSize: 12.5,
              fontWeight: on ? 800 : 700,
              cursor: "pointer",
              background: on ? "var(--brand)" : "transparent",
              color: on ? "#fff" : "var(--muted)",
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Profile({
  lang,
  user,
  onChangeLang,
  onGoCertificates,
  onGoPremium,
  onGoAdmin,
  onGoSettings,
  theme,
  density,
  onToggleTheme,
  onToggleDensity,
  visualStyle,
  onChangeStyle,
}: {
  lang: Lang;
  user: UserDto | null;
  onChangeLang: (l: Lang) => void;
  onGoCertificates?: () => void;
  onGoPremium?: () => void;
  onGoAdmin?: () => void;
  onGoSettings?: () => void;
  theme: "light" | "dark";
  density: "comfortable" | "compact";
  onToggleTheme: () => void;
  onToggleDensity: () => void;
  visualStyle: StyleId;
  onChangeStyle: (s: StyleId) => void;
}) {
  const [stats, setStats] = useState<ProfileStats | null>(null);
  const [ref, setRef] = useState<ReferralInfo | null>(null);
  const [rank, setRank] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [claimCode, setClaimCode] = useState("");
  const [claimed, setClaimed] = useState(false);
  const [toast, setToast] = useState("");

  useEffect(() => {
    void (async () => {
      const [s, r] = await Promise.all([getUserStats(), getReferral()]);
      setStats(s);
      setRef(r);
    })();
    void (async () => {
      try {
        // Server'da to'liq ro'yxat bo'yicha hisoblanadi — top-N (masalan top-50)
        // kesishidan mustaqil, shuning uchun har qanday o'rindagi user rank'ini ko'radi.
        const { rank: r } = await getMyRank("all");
        setRank(r);
      } catch {
        /* reyting yo'q — e'tibor bermaymiz */
      }
    })();
  }, [user]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 1600);
  }
  function copyLink() {
    if (!ref) return;
    void navigator.clipboard?.writeText(ref.link).then(() => {
      setCopied(true);
      flash(t(lang, "copied"));
      setTimeout(() => setCopied(false), 1500);
    });
  }
  async function doClaim() {
    const code = claimCode.trim();
    if (!code) return;
    try {
      const res = await claimReferral(code);
      if (res.claimed) {
        setClaimed(true);
        setClaimCode("");
        flash(t(lang, "referral_claimed"));
        setRef(await getReferral());
      }
    } catch {
      /* xato toast api.ts orqali chiqadi */
    }
  }

  const isAdmin = user?.role === "admin" || user?.role === "superadmin";

  const rowLink: CSSProperties = {
    width: "100%",
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: 14,
    border: "none",
    background: "none",
    cursor: "pointer",
    textAlign: "left",
    color: "var(--text)",
  };

  return (
    <div style={{ padding: "2px 16px 96px", maxWidth: 560, margin: "0 auto" }}>
      {/* top grid: identity | stats | record */}
      <div className="pgrid" style={{ marginTop: 6 }}>
        {/* identity */}
        <div style={{ ...cardBase, padding: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
            <div style={{ position: "relative", flex: "none" }}>
              <div
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: "50%",
                  background: "linear-gradient(135deg,#2AABEE,#6366f1)",
                  display: "grid",
                  placeItems: "center",
                  color: "#fff",
                  fontWeight: 800,
                  fontSize: 21,
                }}
              >
                {initialsOf(user?.fullName)}
              </div>
              {user?.isPremium && (
                <div
                  style={{
                    position: "absolute",
                    top: -3,
                    right: -3,
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    background: "var(--premium)",
                    border: "2px solid var(--surface)",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <Icon name="crown" color="#fff" size={13} />
                </div>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 17, fontWeight: 800 }}>{user?.fullName ?? "—"}</div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 1 }}>
                {roleLabel(lang, user?.role)}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                  marginTop: 6,
                  color: "var(--faint)",
                  fontSize: 11.5,
                  fontFamily: "ui-monospace,monospace",
                }}
              >
                ID: {user?.id?.slice(0, 8) ?? "—"}
              </div>
            </div>
          </div>
        </div>

        {/* stats */}
        {stats && <StatsCard lang={lang} stats={stats} />}

        {/* record */}
        {stats && (
          <div
            style={{
              background: "linear-gradient(135deg,rgba(34,197,94,.14),rgba(16,185,129,.04))",
              border: "1px solid rgba(34,197,94,.3)",
              borderRadius: 16,
              padding: 16,
              boxShadow: "var(--shadow)",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 7, color: "var(--green)" }}>
              <Icon name="trophy" color="var(--green)" size={15} />
              <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 0.6 }}>
                {t(lang, "record_result")}
              </span>
            </div>
            <div style={{ fontSize: 36, fontWeight: 800, color: "var(--green)", marginTop: 10 }}>
              {stats.bestPercent}%
            </div>
          </div>
        )}
      </div>

      {/* yutuqlar — REAL: reyting o'rni + sertifikatlar soni (soxta daraja/XP formula YO'Q) */}
      {stats && (rank != null || stats.certificates > 0) && (
        <div
          style={{
            ...cardBase,
            marginTop: 12,
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          {rank != null && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                background: "var(--surface-2)",
                borderRadius: 999,
                padding: "7px 13px",
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              <Icon name="trophy" color="var(--gold)" size={14} />
              {t(lang, "record_rank")}: #{rank}
            </span>
          )}
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              background: "var(--surface-2)",
              borderRadius: 999,
              padding: "7px 13px",
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            <Icon name="cap" color="var(--brand)" size={14} />
            {t(lang, "stat_certificates")}: {stats.certificates}
          </span>
        </div>
      )}

      {/* referral */}
      {ref && (
        <div
          style={{
            marginTop: 12,
            background: "linear-gradient(120deg,#8b5cf6,#6366f1)",
            borderRadius: 16,
            padding: 16,
            color: "#fff",
            boxShadow: "0 8px 20px rgba(139,92,246,.3)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                flex: "none",
                borderRadius: 10,
                background: "rgba(255,255,255,.2)",
                display: "grid",
                placeItems: "center",
              }}
            >
              <Icon name="userPlus" color="#fff" size={18} />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800 }}>{t(lang, "referral_title")}</div>
              <div style={{ fontSize: 11, opacity: 0.9 }}>{t(lang, "referral_reward_hint")}</div>
            </div>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginTop: 13,
              background: "rgba(0,0,0,.16)",
              borderRadius: 11,
              padding: "4px 4px 4px 12px",
            }}
          >
            <div
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 11.5,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                fontFamily: "ui-monospace,monospace",
              }}
            >
              {ref.link}
            </div>
            <button
              onClick={copyLink}
              style={{
                flex: "none",
                border: "none",
                borderRadius: 8,
                background: "#fff",
                color: "#6366f1",
                fontWeight: 800,
                fontSize: 12,
                padding: "8px 14px",
                cursor: "pointer",
              }}
            >
              {copied ? t(lang, "copied") : t(lang, "copy_link")}
            </button>
          </div>
          {/* REAL referral maydonlari: taklif qilinganlar (count) + ishlab topilgan
              kunlar (rewardDays). Soxta "keyingigacha"/progress formula YO'Q. */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 12 }}>
            <div
              style={{
                background: "rgba(255,255,255,.12)",
                borderRadius: 11,
                padding: "11px 6px",
                textAlign: "center",
              }}
            >
              <div style={{ fontSize: 18, fontWeight: 800 }}>{ref.count}</div>
              <div style={{ fontSize: 9, opacity: 0.85, letterSpacing: 0.4 }}>
                {t(lang, "referral_invited")}
              </div>
            </div>
            <div
              style={{
                background: "rgba(255,255,255,.12)",
                borderRadius: 11,
                padding: "11px 6px",
                textAlign: "center",
              }}
            >
              <div style={{ fontSize: 18, fontWeight: 800 }}>{ref.rewardDays}</div>
              <div style={{ fontSize: 9, opacity: 0.85, letterSpacing: 0.4 }}>
                {t(lang, "referral_days")}
              </div>
            </div>
          </div>
          {/* claim */}
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <input
              value={claimCode}
              onChange={(e) => setClaimCode(e.target.value)}
              placeholder={t(lang, "referral_claim_ph")}
              style={{
                flex: 1,
                minWidth: 0,
                border: "none",
                borderRadius: 10,
                padding: "10px 12px",
                fontSize: 13,
                background: "rgba(255,255,255,.16)",
                color: "#fff",
                outline: "none",
              }}
            />
            <button
              onClick={() => void doClaim()}
              disabled={claimed}
              style={{
                flex: "none",
                border: "none",
                borderRadius: 10,
                background: "#fff",
                color: "#6366f1",
                fontWeight: 800,
                fontSize: 12.5,
                padding: "10px 16px",
                cursor: claimed ? "default" : "pointer",
                opacity: claimed ? 0.7 : 1,
              }}
            >
              {claimed ? t(lang, "referral_claimed") : t(lang, "referral_claim_btn")}
            </button>
          </div>
        </div>
      )}

      {/* settings links */}
      <div
        style={{
          marginTop: 12,
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 16,
          overflow: "hidden",
          boxShadow: "var(--shadow)",
        }}
      >
        <button
          onClick={onGoCertificates}
          style={{ ...rowLink, borderBottom: "1px solid var(--border)" }}
        >
          <Icon name="cap" color="#10b981" size={19} />
          <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{t(lang, "my_certs")}</span>
          <Icon name="chevRight" color="var(--faint)" size={18} />
        </button>
        <button
          onClick={onGoPremium}
          style={{ ...rowLink, borderBottom: isAdmin ? "1px solid var(--border)" : "none" }}
        >
          <Icon name="premium" color="#f59e0b" size={19} />
          <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{t(lang, "subscription")}</span>
          <Icon name="chevRight" color="var(--faint)" size={18} />
        </button>
        {onGoSettings && (
          <button onClick={onGoSettings} style={rowLink}>
            <Icon name="gear" color="var(--muted)" size={19} />
            <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>
              {t(lang, "settings_title")}
            </span>
            <Icon name="chevRight" color="var(--faint)" size={18} />
          </button>
        )}
        {isAdmin && (
          <button onClick={onGoAdmin} style={rowLink}>
            <Icon name="gear" color="var(--muted)" size={19} />
            <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{t(lang, "admin_panel")}</span>
            <Icon name="chevRight" color="var(--faint)" size={18} />
          </button>
        )}
      </div>

      {/* appearance: theme + density */}
      <div style={{ ...cardBase, marginTop: 12 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: 13,
            fontWeight: 700,
            marginBottom: 12,
          }}
        >
          <Icon name={theme === "dark" ? "moon" : "sun"} color="var(--text)" size={15} />
          {t(lang, "appearance")}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            marginBottom: 10,
          }}
        >
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{t(lang, "theme_label")}</span>
          <div style={{ minWidth: 170 }}>
            <Toggle
              options={[
                { key: "light", label: t(lang, "theme_light") },
                { key: "dark", label: t(lang, "theme_dark") },
              ]}
              value={theme}
              onSelect={(k) => {
                if (k !== theme) onToggleTheme();
              }}
            />
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{t(lang, "density_label")}</span>
          <div style={{ minWidth: 170 }}>
            <Toggle
              options={[
                { key: "comfortable", label: t(lang, "density_comfortable") },
                { key: "compact", label: t(lang, "density_compact") },
              ]}
              value={density}
              onSelect={(k) => {
                if (k !== density) onToggleDensity();
              }}
            />
          </div>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--muted)", margin: "14px 0 8px" }}>
          {t(lang, "style_label")}
        </div>
        <StylePicker lang={lang} value={visualStyle} onSelect={onChangeStyle} />
      </div>

      {/* [№14] Bildirishnomalar — opt-out */}
      <NotifyCard lang={lang} />

      {/* language */}
      <div style={{ ...cardBase, marginTop: 12 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 700,
            marginBottom: 10,
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Icon name="target" color="var(--text)" size={15} />
          {t(lang, "language")}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {LANGS.map((code) => {
            const on = code === lang;
            return (
              <button
                key={code}
                onClick={() => onChangeLang(code)}
                style={{
                  flex: 1,
                  border: `1px solid ${on ? "var(--brand)" : "var(--border)"}`,
                  borderRadius: 10,
                  padding: 9,
                  fontSize: 12,
                  fontWeight: 800,
                  textTransform: "uppercase",
                  cursor: "pointer",
                  background: on ? "var(--brand)" : "var(--surface)",
                  color: on ? "#fff" : "var(--muted)",
                }}
              >
                {code}
              </button>
            );
          })}
        </div>
      </div>

      {toast && (
        <div
          style={{
            position: "fixed",
            left: "50%",
            bottom: 90,
            transform: "translateX(-50%)",
            background: "var(--text)",
            color: "var(--canvas)",
            padding: "9px 16px",
            borderRadius: 999,
            fontSize: 13,
            fontWeight: 700,
            boxShadow: "var(--shadow-lg)",
            zIndex: 50,
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

/** [№14] Bot re-engagement xabarlarini yoqish/o'chirish (kuniga max 1 xabar). */
function NotifyCard({ lang }: { lang: Lang }) {
  const [optOut, setOptOut] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void getNotifyPref()
      .then((r) => {
        if (alive) setOptOut(r.notifyOptOut);
      })
      .catch(() => {
        /* sozlama yuklanmadi — karta ko'rsatilmaydi */
      });
    return () => {
      alive = false;
    };
  }, []);
  if (optOut === null) return null;
  return (
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 16,
        padding: 15,
        boxShadow: "var(--shadow)",
        marginTop: 12,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          fontSize: 13,
          fontWeight: 700,
          marginBottom: 10,
        }}
      >
        <Icon name="bell" color="var(--text)" size={15} />
        {t(lang, "notif_title")}
      </div>
      <div
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}
      >
        <span style={{ fontSize: 12.5, color: "var(--muted)", flex: 1, lineHeight: 1.45 }}>
          {t(lang, "notif_sub")}
        </span>
        <button
          onClick={async () => {
            if (busy) return;
            setBusy(true);
            try {
              const r = await setNotifyPref(!optOut);
              setOptOut(r.notifyOptOut);
            } catch {
              /* xato toast api.ts orqali */
            } finally {
              setBusy(false);
            }
          }}
          disabled={busy}
          aria-label="notify"
          style={{
            flex: "none",
            width: 46,
            height: 26,
            borderRadius: 999,
            border: "none",
            background: optOut ? "var(--surface-2)" : "var(--green)",
            position: "relative",
            cursor: "pointer",
            transition: "background .2s ease",
          }}
        >
          <span
            style={{
              position: "absolute",
              top: 3,
              left: optOut ? 3 : 23,
              width: 20,
              height: 20,
              borderRadius: 999,
              background: "#fff",
              transition: "left .2s ease",
              boxShadow: "0 1px 4px rgba(0,0,0,.25)",
            }}
          />
        </button>
      </div>
    </div>
  );
}
