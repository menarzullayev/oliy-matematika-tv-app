import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import type { UserDto } from "@malakapro/shared";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import type { MaterialModuleListItem } from "../types";

/**
 * [B6/O4] Kategoriya yorlig'i — xom enum ("school"/"kindergarten") o'rniga i18n.
 * Kanonik: school/kindergarten (jonli DB, seed, admin). Eski "maktab"/"bogcha"
 * qiymatlar ham xaritalanadi (migratsiya shart bo'lmasin), noma'lum → o'zi.
 */
export function categoryLabel(cat: string, lang: Lang): string {
  const c = (cat || "").toLowerCase();
  if (c === "school" || c === "maktab") return t(lang, "admin_cat_school");
  if (c === "kindergarten" || c === "bogcha") return t(lang, "admin_cat_kindergarten");
  return cat;
}

/**
 * Materiallar tab — .dc.html spec `isMaterials` / `vals_materials` (1091-1148) 1:1.
 * Kategoriya segmented chip'lari (agar modullarda kategoriya bo'lsa) + qidiruv
 * qutisi (client-side, nom/tavsif bo'yicha) + modul kartalari (soft-rang ikonka,
 * nom, tavsif, mavzu/fayl chip'lari, PRO badge + 🔒 lock — hasAccess bo'yicha).
 *
 * Shell-wrapped (material-list chrome). Kartaga bosilganda modul-detail ochiladi
 * (mavjud modul→mavzu→fayl oqimi buzilmaydi). Spec accordion o'rniga karta —
 * ro'yxat payload'ida topics[] yo'q, shu bois detail alohida yuklanadi.
 */

/** Modul aksenti — id bo'yicha barqaror palitra (spec turli aksent kartalar). */
const ACCENTS = ["#14b8a6", "#2AABEE", "#8b5cf6", "#f59e0b", "#22c55e", "#ec4899", "#6366f1"];
export function moduleAccent(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return ACCENTS[h % ACCENTS.length];
}

function isPro(m: MaterialModuleListItem): boolean {
  const tier = (m.tier || "").toLowerCase();
  return m.isPremium || tier === "pro" || tier === "premium";
}

export function Materials({
  lang,
  user,
  materials,
  onOpen,
}: {
  lang: Lang;
  user: UserDto | null;
  materials: MaterialModuleListItem[];
  onOpen: (id: string) => void;
}) {
  void user;
  // Kategoriyalar — agar modullarda bir nechta xil kategoriya bo'lsa (aks holda omit).
  const cats = useMemo(() => {
    const set = new Set<string>();
    for (const m of materials) if (m.category) set.add(m.category);
    const list = [...set];
    return list.length > 1
      ? [
          { key: "all", label: t(lang, "all_word") },
          ...list.map((c) => ({ key: c, label: categoryLabel(c, lang) })),
        ]
      : [];
  }, [materials, lang]);

  const [cat, setCat] = useState("all");
  const [query, setQuery] = useState("");

  const byCat =
    cat === "all" || cats.length === 0 ? materials : materials.filter((m) => m.category === cat);
  const q = query.trim().toLowerCase();
  const list = q
    ? byCat.filter((m) => `${m.name} ${m.description}`.toLowerCase().includes(q))
    : byCat;

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "6px 16px 24px" }}>
      {/* Kategoriya chip'lari (segmented) */}
      {cats.length > 0 && (
        <div
          style={{
            display: "flex",
            gap: 5,
            background: "var(--surface-2)",
            borderRadius: 14,
            padding: 5,
            marginBottom: 12,
          }}
        >
          {cats.map((c) => {
            const active = c.key === cat;
            const style: CSSProperties = {
              flex: 1,
              border: "none",
              borderRadius: 11,
              padding: 9,
              fontSize: 13,
              fontWeight: 750,
              cursor: "pointer",
              fontFamily: "inherit",
              transition: ".2s",
              background: active ? "var(--surface)" : "transparent",
              color: active ? "var(--material)" : "var(--muted)",
              boxShadow: active ? "var(--shadow)" : "none",
            };
            return (
              <button key={c.key} onClick={() => setCat(c.key)} style={style}>
                {c.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Qidiruv qutisi */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 9,
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 13,
          padding: "11px 13px",
          marginBottom: 14,
          boxShadow: "var(--shadow)",
        }}
      >
        <Icon name="search" color="var(--faint)" size={17} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(lang, "search_ph")}
          style={{
            flex: 1,
            border: "none",
            outline: "none",
            background: "transparent",
            fontSize: 13.5,
            color: "var(--text)",
            fontFamily: "inherit",
          }}
        />
      </div>

      {materials.length === 0 && (
        <p style={{ opacity: 0.6, textAlign: "center", padding: "24px 0" }}>
          {t(lang, "no_materials")}
        </p>
      )}
      {materials.length > 0 && list.length === 0 && (
        <div
          style={{ textAlign: "center", padding: "40px 0", color: "var(--faint)", fontSize: 13 }}
        >
          <Icon
            name="search"
            color="var(--faint)"
            size={22}
            style={{ display: "block", margin: "0 auto 8px" }}
          />
          {t(lang, "no_results")}
        </div>
      )}

      {/* Modul kartalari */}
      {list.map((m) => {
        const accent = moduleAccent(m.id);
        const soft = softColor(accent, 0.14);
        const locked = !m.hasAccess;
        const pro = isPro(m);
        return (
          <button
            key={m.id}
            onClick={() => onOpen(m.id)}
            style={{
              position: "relative",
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
              alignItems: "flex-start",
              cursor: "pointer",
              boxShadow: "var(--shadow)",
              animation: "mpRise .35s ease both",
            }}
          >
            {/* PRO badge */}
            {pro && (
              <span
                style={{
                  position: "absolute",
                  top: 10,
                  right: 10,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  background: "linear-gradient(135deg,#fcd34d 0%,#f59e0b 100%)",
                  color: "#7c2d12",
                  fontSize: 9.5,
                  fontWeight: 900,
                  letterSpacing: ".4px",
                  padding: "4px 9px",
                  borderRadius: 999,
                  boxShadow: "0 4px 12px rgba(245,158,11,.45)",
                }}
              >
                <Icon name="premium" color="#7c2d12" size={11} />
                PRO
              </span>
            )}
            {/* Ikonka badge (lock bo'lsa qulf) */}
            <div
              style={{
                width: 46,
                height: 46,
                flex: "none",
                borderRadius: 13,
                background: locked ? "var(--surface-2)" : soft,
                display: "grid",
                placeItems: "center",
              }}
            >
              <Icon
                name={locked ? "lock" : "materials"}
                color={locked ? "var(--faint)" : accent}
                size={23}
              />
            </div>
            <div style={{ flex: 1, minWidth: 0, paddingRight: pro ? 44 : 0 }}>
              <div style={{ fontSize: 14.5, fontWeight: 800, lineHeight: 1.25 }}>{m.name}</div>
              {m.description && (
                <div
                  style={{ fontSize: 12, color: "var(--muted)", marginTop: 2, lineHeight: 1.35 }}
                >
                  {m.description}
                </div>
              )}
              <div
                style={{
                  marginTop: 9,
                  display: "flex",
                  gap: 6,
                  alignItems: "center",
                  flexWrap: "wrap",
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: accent,
                    background: soft,
                    padding: "3px 8px",
                    borderRadius: 999,
                  }}
                >
                  <Icon name="courses" color={accent} size={12} />
                  {m.topicsCount} {t(lang, "topics_count")}
                </span>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: accent,
                    background: soft,
                    padding: "3px 8px",
                    borderRadius: 999,
                  }}
                >
                  <Icon name="doc" color={accent} size={12} />
                  {m.filesCount} {t(lang, "files_count")}
                </span>
                {m.isDemo && (
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 800,
                      color: "#16a34a",
                      background: softColor("#22c55e", 0.14),
                      padding: "3px 8px",
                      borderRadius: 999,
                    }}
                  >
                    {t(lang, "demo")}
                  </span>
                )}
              </div>
            </div>
            <Icon
              name="chevRight"
              color="var(--faint)"
              size={20}
              style={{ flex: "none", alignSelf: "center" }}
            />
          </button>
        );
      })}
    </div>
  );
}
