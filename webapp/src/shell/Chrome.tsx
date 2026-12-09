import type { CSSProperties, ReactNode } from "react";
import { Icon } from "../icons";
import { t, LANGS } from "../i18n";
import type { Lang } from "../i18n";
import { haptic } from "../telegram";

/**
 * App chrome — .dc.html spec 1:1 (header 100-131, bottom nav 2416-2426).
 * Header: back/brand + title/sub + til pill'lar + fullscreen + tema tugmasi.
 * BottomNav: 7 tab (home,tests,materials,interaktiv,live,natijalar,profile).
 * Barcha ranglar CSS o'zgaruvchilari (var(--...)) orqali — tema toggle jonli ishlaydi.
 */
export type TabId =
  "home" | "tests" | "materials" | "interaktiv" | "live" | "natijalar" | "profile";

// Til ro'yxati i18n registridan dinamik — yangi til fayli qo'shilsa pill avtomatik chiqadi
// (avval qattiq ["uz","ru","en"] edi — kk qo'shilganda header'да ko'rinmay qolgan bug).
const LANG_CODES: Lang[] = LANGS;

/** Til pill — spec 3424-3425. */
function LangPill({ code, active, onSel }: { code: Lang; active: boolean; onSel: () => void }) {
  return (
    <button
      onClick={onSel}
      style={{
        border: "none",
        borderRadius: 999,
        padding: "4px 8px",
        fontSize: 11,
        fontWeight: 800,
        textTransform: "uppercase",
        cursor: "pointer",
        background: active ? "var(--brand)" : "transparent",
        color: active ? "#fff" : "var(--muted)",
      }}
    >
      {code}
    </button>
  );
}

export function Header({
  showBack,
  showBrand,
  title,
  sub,
  lang,
  onLang,
  fullscreen,
  canFullscreen = false,
  onToggleFull,
  theme,
  onToggleTheme,
  onBack,
}: {
  showBack: boolean;
  showBrand: boolean;
  title: string;
  sub?: string;
  lang: Lang;
  onLang: (l: Lang) => void;
  fullscreen: boolean;
  canFullscreen?: boolean;
  onToggleFull: () => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onBack: () => void;
}) {
  return (
    <div
      className="fs-wrap"
      style={{
        position: "relative",
        zIndex: 3,
        display: "flex",
        alignItems: "center",
        gap: 10,
        // [Bot API 8.0] Fullscreen'da Telegram tepa boshqaruvi ostidan tushmaslik uchun
        // content-safe-area inset (Telegram avtomat --tg-content-safe-area-inset-top beradi).
        padding: "calc(8px + var(--tg-content-safe-area-inset-top, 0px)) 12px 10px",
        flex: "none",
        background: "var(--header-bg)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        borderBottom: "1px solid var(--border)",
      }}
    >
      {showBack && (
        <button
          onClick={onBack}
          aria-label="Ortga"
          style={{
            width: 38,
            height: 38,
            flex: "none",
            border: "none",
            borderRadius: 12,
            background: "var(--surface)",
            color: "var(--text)",
            boxShadow: "var(--shadow)",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <svg
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
      )}
      {showBrand && (
        <div
          style={{
            width: 38,
            height: 38,
            flex: "none",
            borderRadius: 12,
            background: "linear-gradient(135deg,#2AABEE,#1f8fca)",
            display: "grid",
            placeItems: "center",
            color: "#fff",
            fontWeight: 800,
            fontSize: 19,
            boxShadow: "0 4px 12px rgba(42,171,238,.4)",
          }}
        >
          M
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 17,
            fontWeight: 750,
            lineHeight: 1.15,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {title}
        </div>
        {sub && (
          <div
            style={{
              fontSize: 11.5,
              color: "var(--muted)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {sub}
          </div>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
        <div
          style={{
            display: "flex",
            gap: 3,
            background: "var(--surface)",
            borderRadius: 999,
            padding: 3,
            boxShadow: "var(--shadow)",
          }}
        >
          {LANG_CODES.map((code) => (
            <LangPill key={code} code={code} active={lang === code} onSel={() => onLang(code)} />
          ))}
        </div>
        {canFullscreen && (
          <button
            onClick={onToggleFull}
            aria-label="Full ekran"
            style={{
              width: 34,
              height: 34,
              flex: "none",
              border: "none",
              borderRadius: 999,
              background: fullscreen ? "var(--brand)" : "var(--surface)",
              color: fullscreen ? "#fff" : "var(--text)",
              boxShadow: "var(--shadow)",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
            }}
          >
            {fullscreen ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3" />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
              </svg>
            )}
          </button>
        )}
        <button
          onClick={onToggleTheme}
          aria-label="Tema"
          style={{
            width: 34,
            height: 34,
            flex: "none",
            border: "none",
            borderRadius: 999,
            background: "var(--surface)",
            color: "var(--text)",
            boxShadow: "var(--shadow)",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} color="var(--text)" size={17} />
        </button>
      </div>
    </div>
  );
}

interface Tab {
  id: TabId;
  icon: string;
  labelKey: string;
}
const TABS: Tab[] = [
  { id: "home", icon: "home", labelKey: "navb_home" },
  { id: "tests", icon: "tests", labelKey: "navb_tests" },
  { id: "materials", icon: "materials", labelKey: "navb_materials" },
  { id: "interaktiv", icon: "interaktiv", labelKey: "navb_interaktiv" },
  { id: "live", icon: "live", labelKey: "navb_live" },
  { id: "natijalar", icon: "natijalar", labelKey: "navb_results" },
  { id: "profile", icon: "profile", labelKey: "navb_profile" },
];

/** Tab aktiv rangi — live=qizil, interaktiv=binafsha, aks holda brend (spec 3431). */
function tabColor(id: TabId, active: boolean): string {
  if (!active) return "var(--faint)";
  if (id === "live") return "#ef4444";
  if (id === "interaktiv") return "#8b5cf6";
  return "var(--brand)";
}

export function BottomNav({
  active,
  onSelect,
  lang,
}: {
  active: TabId;
  onSelect: (id: TabId) => void;
  lang: Lang;
}) {
  return (
    <div
      className="fs-wrap"
      style={{
        position: "relative",
        zIndex: 4,
        flex: "none",
        display: "flex",
        padding:
          "7px 6px calc(7px + var(--tg-safe-area-inset-bottom, env(safe-area-inset-bottom)))",
        background: "var(--nav-bg)",
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        borderTop: "1px solid var(--border)",
      }}
    >
      {TABS.map((tab) => {
        const isActive = tab.id === active;
        const col = tabColor(tab.id, isActive);
        return (
          <button
            key={tab.id}
            onClick={() => {
              haptic("light");
              onSelect(tab.id);
            }}
            style={{
              flex: 1,
              border: "none",
              background: "none",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 3,
              padding: "4px 0",
              cursor: "pointer",
              position: "relative",
            }}
          >
            {/* aktiv nuqta indikatori — spec 3435 */}
            <span
              style={{
                position: "absolute",
                top: -7,
                width: 20,
                height: 3,
                borderRadius: 999,
                background: col,
                display: isActive ? "block" : "none",
              }}
            />
            <Icon name={tab.icon} color={col} size={22} />
            <span
              className="mp-nav-label"
              data-active={isActive ? "true" : "false"}
              style={{
                fontSize: 9,
                fontWeight: isActive ? 800 : 600,
                color: col,
                whiteSpace: "nowrap",
                letterSpacing: "-.1px",
              }}
            >
              {t(lang, tab.labelKey)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Telefon ramka + scroll oynasi: header (tepa), kontent (o'rta scroll), nav (past). */
export function Shell({
  header,
  nav,
  children,
}: {
  header: ReactNode;
  nav: ReactNode;
  children: ReactNode;
}) {
  const scroll: CSSProperties = {
    flex: 1,
    overflowY: "auto",
    overflowX: "hidden",
    position: "relative",
    zIndex: 2,
    paddingBottom: nav ? 8 : 0,
  };
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--canvas)",
        color: "var(--text)",
      }}
    >
      {header}
      <div className="noscroll" style={scroll}>
        {children}
      </div>
      {nav}
    </div>
  );
}
