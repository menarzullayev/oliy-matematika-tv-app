import type { CSSProperties } from "react";
import { t, LANGS, type Lang } from "../i18n";
import { Icon } from "../icons";

/**
 * In-app settings: language, theme, haptics. Opened from Telegram's context-menu
 * "Settings" item (SettingsButton) and from Profile. Persistence (CloudStorage with
 * localStorage fallback) is done by the caller (App) via storage.ts prefs.
 */

const card: CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: 16,
  padding: 14,
  boxShadow: "var(--shadow)",
};

function Segmented<K extends string>({
  options,
  value,
  onSelect,
  label,
}: {
  options: { key: K; label: string }[];
  value: K;
  onSelect: (k: K) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: "flex", gap: 8 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <button
            key={o.key}
            role="radio"
            aria-checked={on}
            onClick={() => onSelect(o.key)}
            style={{
              flex: 1,
              border: `1px solid ${on ? "var(--brand)" : "var(--border)"}`,
              borderRadius: 10,
              padding: 10,
              fontSize: 12.5,
              fontWeight: 800,
              cursor: "pointer",
              background: on ? "var(--brand)" : "var(--surface)",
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

export function Settings({
  lang,
  theme,
  haptics,
  synced,
  onChangeLang,
  onSetTheme,
  onSetHaptics,
}: {
  lang: Lang;
  theme: "light" | "dark";
  haptics: boolean;
  /** true when Telegram CloudStorage backs the preferences */
  synced: boolean;
  onChangeLang: (l: Lang) => void;
  onSetTheme: (t: "light" | "dark") => void;
  onSetHaptics: (on: boolean) => void;
}) {
  return (
    <div style={{ padding: "4px 0 24px", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={card}>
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
          <Icon name="target" color="var(--text)" size={15} />
          {t(lang, "language")}
        </div>
        <Segmented
          label={t(lang, "language")}
          value={lang}
          onSelect={onChangeLang}
          options={LANGS.map((code) => ({ key: code, label: code.toUpperCase() }))}
        />
      </div>

      <div style={card}>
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
          <Icon name={theme === "dark" ? "moon" : "sun"} color="var(--text)" size={15} />
          {t(lang, "theme_label")}
        </div>
        <Segmented
          label={t(lang, "theme_label")}
          value={theme}
          onSelect={onSetTheme}
          options={[
            { key: "light", label: t(lang, "theme_light") },
            { key: "dark", label: t(lang, "theme_dark") },
          ]}
        />
      </div>

      <div style={card}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "settings_haptics")}</div>
        <div style={{ fontSize: 12, color: "var(--muted)", margin: "3px 0 10px" }}>
          {t(lang, "settings_haptics_hint")}
        </div>
        <Segmented
          label={t(lang, "settings_haptics")}
          value={haptics ? "on" : "off"}
          onSelect={(k) => onSetHaptics(k === "on")}
          options={[
            { key: "on", label: t(lang, "settings_on") },
            { key: "off", label: t(lang, "settings_off") },
          ]}
        />
      </div>

      <div style={{ fontSize: 11.5, color: "var(--muted)", textAlign: "center", padding: "0 8px" }}>
        {t(lang, synced ? "settings_synced" : "settings_local_only")}
      </div>
    </div>
  );
}
