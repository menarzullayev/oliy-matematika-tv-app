import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import type { UserDto } from "@malakapro/shared";
import { Icon } from "../icons";
import { t } from "../i18n";
import { getPricingPlans, type PricingPlanPublic } from "../api";
import type { Lang } from "../i18n";
import { fmt, softColor } from "../theme";
import { getTiers, getSubscriptionStatus } from "../api";
import type { TierInfo, SubscriptionStatus } from "../types";

/**
 * Premium ekran — .dc.html spec `vals_premium` + `isPremium` template (1604-1678) 1:1.
 * GOLD hero (joriy tarif) → value stats (4) → benefits ro'yxati → tarif kartalari
 * (real getTiers) → taqqoslash matritsasi → kafolat + FAQ.
 *
 * Marketing kontenti (benefits, pStats, matritsa qatorlari) spec'da qat'iy Uzbek
 * matn — spec ham i18n'дан olmaydi, shu bois shu yerda konstant (1:1). Tugma/sarlavha
 * matnlari i18n orqali. "Tanlash"/"Pro'ga o'tish" → onChoose(tier) → payment ekrani.
 */

const GOLD = "#f59e0b";
const TIER_ORDER: Record<string, number> = { free: 0, standart: 1, pro: 2 };

function tierAccent(tier: string): string {
  if (tier === "pro") return GOLD;
  if (tier === "standart") return "#2AABEE";
  return "#64748b";
}
function tierIcon(tier: string): string {
  if (tier === "pro") return "crown";
  if (tier === "standart") return "star";
  return "shield";
}

/** Spec pStats — value stats (qat'iy). */
const P_STATS = [
  { v: "500+", l: "premium test" },
  { v: "10", l: "kurs · darslik" },
  { v: "∞", l: "urinish" },
  { v: "PDF", l: "sertifikat" },
];

/** Spec benefits — nima ochiladi (qat'iy Uzbek, spec bilan aynan). */
const BENEFITS: { ic: string; c: string; t: string; d: string }[] = [
  {
    ic: "book",
    c: "#2AABEE",
    t: "Barcha premium testlar",
    d: "500+ savol, doimiy yangilanib turadi",
  },
  {
    ic: "repeat",
    c: "#8b5cf6",
    t: "Cheksiz urinishlar",
    d: "Har bir testni xohlagancha qayta ishlang",
  },
  { ic: "cap", c: "#22c55e", t: "Kurslar va darsliklar", d: "4 modul, interaktiv o‘quv dvigateli" },
  { ic: "materials", c: "#14b8a6", t: "To‘liq materiallar", d: "PDF, audio va video — cheklovsiz" },
  { ic: "game", c: "#8b5cf6", t: "Barcha simulyatorlar", d: "Har vaziyat, chuqur tahlil bilan" },
  {
    ic: "live",
    c: "#ef4444",
    t: "Live va Duel — to‘liq",
    d: "Qatnashing, mukofot va reyting yig‘ing",
  },
  { ic: "trophy", c: "#f59e0b", t: "PDF sertifikat + QR", d: "Rasmiy, tekshiriladigan sertifikat" },
  {
    ic: "bell",
    c: "#0ea5e9",
    t: "Reklamasiz · ustuvor yordam",
    d: "Tezkor javob, xalaqitsiz tajriba",
  },
];

interface Cell {
  v: string;
  c: string;
}
const OK: Cell = { v: "✓", c: "#22c55e" };
const NO: Cell = { v: "—", c: "var(--faint)" };
const lim = (txt: string): Cell => ({ v: txt, c: "#d97706" });

/** Spec matritsa qatorlari [feature, free, standart, pro] (qat'iy). */
const MATRIX: [string, Cell, Cell, Cell][] = [
  ["Demo testlar", OK, OK, OK],
  ["To‘liq test bazasi (500+)", NO, OK, OK],
  ["Urinishlar", lim("3/kun"), OK, OK],
  ["Kurslar va darsliklar", NO, OK, OK],
  ["Materiallar (PDF/audio/video)", NO, lim("qisman"), OK],
  ["Simulyator vaziyatlari", lim("1 ta"), OK, OK],
  ["Live va Duel", lim("ko‘rish"), OK, OK],
  ["PDF sertifikat + QR", NO, NO, OK],
  ["Reklamasiz · ustuvor yordam", NO, NO, OK],
];

export function Premium({
  lang,
  user,
  onChoose,
  onContact,
}: {
  lang: Lang;
  user: UserDto | null;
  onChoose: (tier: string, planCode?: string) => void;
  onContact?: () => void;
}) {
  user;
  const [plans, setPlans] = useState<PricingPlanPublic[]>([]);
  useEffect(() => {
    // faqat pullik (standart/pro) va narxi > 0 bo'lgan faol tariflar sotuvga chiqadi
    getPricingPlans()
      .then((r) =>
        setPlans(r.filter((p) => (p.tier === "standart" || p.tier === "pro") && p.amount > 0)),
      )
      .catch(() => setPlans([]));
  }, []);
  const [tiers, setTiers] = useState<TierInfo[]>([]);
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);

  useEffect(() => {
    void (async () => {
      const [tl, st] = await Promise.all([getTiers(lang), getSubscriptionStatus()]);
      setTiers(tl);
      setStatus(st);
    })();
  }, [lang]);

  const curTier = status?.tier ?? "free";
  const curName = tiers.find((x) => x.tier === curTier)?.name ?? "Bepul";
  const curOrder = TIER_ORDER[curTier] ?? 0;

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "4px 16px 96px" }}>
      {/* GOLD HERO */}
      <div
        style={{
          position: "relative",
          borderRadius: 22,
          padding: "24px 18px 20px",
          textAlign: "center",
          overflow: "hidden",
          background: "linear-gradient(150deg,#f59e0b,#f97316)",
          boxShadow: "0 14px 34px rgba(245,158,11,.34)",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "radial-gradient(140px 100px at 50% -10%, rgba(255,255,255,.4), transparent 70%)",
          }}
        />
        <div style={{ position: "relative" }}>
          <div
            style={{
              width: 70,
              height: 70,
              margin: "0 auto",
              borderRadius: 20,
              background: "rgba(255,255,255,.22)",
              display: "grid",
              placeItems: "center",
              boxShadow: "0 8px 20px rgba(0,0,0,.16)",
            }}
          >
            <Icon name="crown" color="#fff" size={38} />
          </div>
          <div
            style={{
              fontSize: 24,
              fontWeight: 850,
              color: "#fff",
              marginTop: 12,
              letterSpacing: "-.3px",
            }}
          >
            {t(lang, "premium_title")}
          </div>
          <div
            style={{
              fontSize: 13,
              color: "rgba(255,255,255,.92)",
              marginTop: 6,
              lineHeight: 1.5,
              maxWidth: 300,
              marginLeft: "auto",
              marginRight: "auto",
            }}
          >
            {t(lang, "premium_hero_sub")}
          </div>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              marginTop: 13,
              background: "rgba(0,0,0,.16)",
              borderRadius: 999,
              padding: "5px 13px",
            }}
          >
            <span style={{ fontSize: 11, color: "rgba(255,255,255,.85)" }}>
              {t(lang, "current_plan")}:
            </span>
            <b style={{ fontSize: 11.5, color: "#fff" }}>{curName}</b>
          </div>
        </div>
      </div>

      {/* VALUE STATS */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8, marginTop: 14 }}>
        {P_STATS.map((st) => (
          <div
            key={st.l}
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: "12px 4px",
              textAlign: "center",
              boxShadow: "var(--shadow)",
            }}
          >
            <div style={{ fontSize: 19, fontWeight: 850, color: "var(--premium)" }}>{st.v}</div>
            <div style={{ fontSize: 9.5, color: "var(--muted)", marginTop: 2, lineHeight: 1.2 }}>
              {st.l}
            </div>
          </div>
        ))}
      </div>

      {/* BENEFITS */}
      <div
        style={{
          fontSize: 14,
          fontWeight: 800,
          margin: "22px 2px 12px",
          display: "flex",
          alignItems: "center",
          gap: 7,
        }}
      >
        <span style={{ fontSize: 16 }}>✨</span>
        {t(lang, "premium_benefits_title")}
      </div>
      <div>
        {BENEFITS.map((b) => (
          <div
            key={b.t}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: "12px 13px",
              marginBottom: 9,
              boxShadow: "var(--shadow)",
              animation: "mpRise .3s ease both",
            }}
          >
            <div
              style={{
                width: 40,
                height: 40,
                flex: "none",
                borderRadius: 11,
                background: softColor(b.c, 0.14),
                display: "grid",
                placeItems: "center",
              }}
            >
              <Icon name={b.ic} color={b.c} size={17} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 750 }}>{b.t}</div>
              <div
                style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2, lineHeight: 1.35 }}
              >
                {b.d}
              </div>
            </div>
            <span
              style={{
                width: 22,
                height: 22,
                flex: "none",
                borderRadius: 999,
                background: "var(--correct-bg)",
                color: "var(--green-d)",
                display: "grid",
                placeItems: "center",
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              ✓
            </span>
          </div>
        ))}
      </div>

      {/* TIER CARDS */}
      <div style={{ fontSize: 14, fontWeight: 800, margin: "22px 2px 12px" }}>
        {t(lang, "premium_compare_title")}
      </div>
      <div>
        {tiers.map((tr) => {
          const accent = tierAccent(tr.tier);
          const isPro = tr.tier === "pro";
          const current = tr.tier === curTier;
          const hasBadge = isPro || tr.tier === "standart";
          const badge = isPro
            ? t(lang, "premium_recommended")
            : tr.tier === "standart"
              ? t(lang, "most_popular")
              : "";
          const badgeBg = isPro ? GOLD : "#2AABEE";
          const showBtn = (TIER_ORDER[tr.tier] ?? 0) > curOrder;
          const cardStyle: CSSProperties = isPro
            ? {
                position: "relative",
                background: "var(--surface)",
                border: `2px solid ${GOLD}`,
                borderRadius: 20,
                padding: "17px 16px 16px",
                marginBottom: 13,
                boxShadow: "0 12px 30px rgba(245,158,11,.22)",
                overflow: "hidden",
              }
            : {
                position: "relative",
                background: "var(--surface)",
                border: `1.5px solid ${current ? accent : "var(--border)"}`,
                borderRadius: 20,
                padding: 16,
                marginBottom: 13,
                boxShadow: "var(--shadow)",
                overflow: "hidden",
              };
          return (
            <div key={tr.tier} style={cardStyle}>
              {hasBadge && (
                <span
                  style={{
                    position: "absolute",
                    top: 0,
                    right: 0,
                    fontSize: 9.5,
                    fontWeight: 800,
                    color: "#fff",
                    background: badgeBg,
                    padding: "4px 12px",
                    borderRadius: "0 0 0 12px",
                    letterSpacing: ".3px",
                  }}
                >
                  {badge}
                </span>
              )}
              <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                <div
                  style={{
                    width: 40,
                    height: 40,
                    flex: "none",
                    borderRadius: 12,
                    background: softColor(accent, 0.14),
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <Icon name={tierIcon(tr.tier)} color={accent} size={22} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 17, fontWeight: 850 }}>{tr.name}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 17, fontWeight: 850, color: accent }}>
                    {tr.price ? `${fmt(tr.price)} ${t(lang, "sum_currency")}` : t(lang, "free")}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--faint)" }}>
                    {tr.price ? `/${t(lang, "month")}` : ""}
                  </div>
                </div>
              </div>
              <div style={{ marginTop: 13, display: "flex", flexDirection: "column", gap: 8 }}>
                {tr.features.slice(0, 4).map((f, i) => (
                  <div
                    key={i}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 8,
                      fontSize: 12.5,
                      color: "var(--text)",
                    }}
                  >
                    <span style={{ color: accent, fontWeight: 800, lineHeight: 1.35 }}>✓</span>
                    <span style={{ lineHeight: 1.35 }}>{f}</span>
                  </div>
                ))}
              </div>
              {showBtn && (
                <button
                  onClick={() => onChoose(tr.tier)}
                  style={{
                    width: "100%",
                    marginTop: 15,
                    border: "none",
                    borderRadius: 13,
                    background: accent,
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: 14.5,
                    padding: 13,
                    cursor: "pointer",
                    boxShadow: "0 8px 20px rgba(0,0,0,.12)",
                    fontFamily: "inherit",
                  }}
                >
                  {isPro ? t(lang, "premium_upgrade") : t(lang, "choose")}
                </button>
              )}
              {current && (
                <div
                  style={{
                    width: "100%",
                    marginTop: 15,
                    borderRadius: 13,
                    background: "var(--surface-2)",
                    color: "var(--muted)",
                    fontWeight: 750,
                    fontSize: 13,
                    padding: 12,
                    textAlign: "center",
                  }}
                >
                  ✓ {t(lang, "premium_active_plan")}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* COMPARISON MATRIX */}
      <div style={{ fontSize: 14, fontWeight: 800, margin: "22px 2px 12px" }}>
        {t(lang, "premium_compare_title")} — batafsil
      </div>
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 16,
          padding: 6,
          boxShadow: "var(--shadow)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 10px 9px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <span
            style={{
              flex: 1.7,
              fontSize: 10,
              fontWeight: 800,
              color: "var(--muted)",
              textTransform: "uppercase",
              letterSpacing: ".3px",
            }}
          >
            {t(lang, "tbl_feature")}
          </span>
          <span
            style={{
              flex: 1,
              textAlign: "center",
              fontSize: 10,
              fontWeight: 800,
              color: "#64748b",
            }}
          >
            Bepul
          </span>
          <span
            style={{
              flex: 1,
              textAlign: "center",
              fontSize: 10,
              fontWeight: 800,
              color: "#2AABEE",
            }}
          >
            Standart
          </span>
          <span
            style={{
              flex: 1,
              textAlign: "center",
              fontSize: 10,
              fontWeight: 800,
              color: "#d97706",
            }}
          >
            Pro
          </span>
        </div>
        {MATRIX.map((r, idx) => (
          <div
            key={r[0]}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "9px 10px",
              borderRadius: 9,
              background: idx % 2 ? "transparent" : "var(--surface-2)",
            }}
          >
            <span style={{ flex: 1.7, fontSize: 11.5, color: "var(--text)", lineHeight: 1.25 }}>
              {r[0]}
            </span>
            {[r[1], r[2], r[3]].map((c, ci) => (
              <span
                key={ci}
                style={{
                  flex: 1,
                  textAlign: "center",
                  fontSize: 11.5,
                  fontWeight: 800,
                  color: c.c,
                }}
              >
                {c.v}
              </span>
            ))}
          </div>
        ))}
      </div>

      {plans.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 8 }}>
            {t(lang, "plans_title")}
          </div>
          {plans.map((p) => (
            <button
              key={p.code}
              onClick={() => onChoose(p.tier, p.code)}
              style={{
                width: "100%",
                textAlign: "left",
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: 13,
                marginBottom: 8,
                cursor: "pointer",
                boxShadow: "var(--shadow)",
                color: "var(--text)",
              }}
            >
              <div style={{ fontWeight: 800, fontSize: 14.5 }}>{p.name}</div>
              {p.description && (
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                  {p.description}
                </div>
              )}
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>
                {p.amount.toLocaleString("ru-RU")} {t(lang, "sum_currency")}
                {p.durationDays ? ` · ${p.durationDays} ${t(lang, "plans_days")}` : ""}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* GUARANTEE + FAQ */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 9,
          marginTop: 16,
          padding: "12px 14px",
          background: "var(--correct-bg)",
          borderRadius: 13,
        }}
      >
        <span style={{ fontSize: 16 }}>🛡️</span>
        <span style={{ fontSize: 12, color: "var(--green-d)", fontWeight: 600, lineHeight: 1.4 }}>
          {t(lang, "premium_guarantee")}
        </span>
      </div>
      <div style={{ textAlign: "center", marginTop: 18, fontSize: 12.5, color: "var(--muted)" }}>
        {t(lang, "premium_faq_q")}{" "}
        <button
          onClick={() => onContact?.()}
          style={{
            border: "none",
            background: "none",
            color: "var(--brand)",
            fontWeight: 800,
            fontSize: 12.5,
            cursor: "pointer",
            padding: 0,
            fontFamily: "inherit",
          }}
        >
          {t(lang, "premium_faq_cta")}
        </button>
      </div>
    </div>
  );
}
