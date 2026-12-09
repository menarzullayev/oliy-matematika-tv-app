import { useEffect, useState, type CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { getSimulators, getPsychoInfo } from "../api";
import type { PsychoInfo } from "../types";

/**
 * [psycho] Arxetip profil intro — birinchi faol psycho o'yinni yuklaydi, mumkin
 * bo'lgan arxetiplarni ko'rsatadi va boshlashni taklif qiladi. Halol ramka:
 * "ballsiz, ilmiy tashxis emas". Psycho o'yin yo'q bo'lsa — halol bo'sh holat.
 */

const backBtn: CSSProperties = {
  width: 38,
  height: 38,
  border: "none",
  borderRadius: 12,
  background: "var(--surface)",
  color: "var(--text)",
  boxShadow: "var(--shadow)",
  display: "grid",
  placeItems: "center",
  cursor: "pointer",
  marginBottom: 12,
};
const chip: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  fontSize: 12,
  fontWeight: 700,
  padding: "6px 14px",
  borderRadius: 999,
  background: "var(--surface-2)",
  color: "var(--muted)",
};

export function PsychoIntro({
  lang,
  onBack,
  onStart,
}: {
  lang: Lang;
  onBack: () => void;
  onStart: (simId: string) => void | Promise<void>;
}) {
  const [info, setInfo] = useState<PsychoInfo | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "empty">("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const list = await getSimulators(lang, "psycho");
        if (!alive) return;
        if (!list.length) {
          setPhase("empty");
          return;
        }
        const detail = await getPsychoInfo(list[0].id, lang);
        if (!alive) return;
        setInfo(detail);
        setPhase("ready");
      } catch {
        if (alive) setPhase("empty");
      }
    })();
    return () => {
      alive = false;
    };
  }, [lang]);

  async function start() {
    if (busy || !info) return;
    setBusy(true);
    try {
      await onStart(info.id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "12px 16px 40px" }}>
          <button onClick={onBack} aria-label={t(lang, "back")} style={backBtn}>
            <Icon name="chevLeft" color="var(--text)" size={21} />
          </button>

          {phase === "loading" && (
            <div style={{ textAlign: "center", color: "var(--muted)", padding: "40px 0" }}>
              {t(lang, "loading")}
            </div>
          )}

          {phase === "empty" && (
            <div style={{ textAlign: "center", color: "var(--muted)", padding: "48px 12px" }}>
              <div style={{ fontSize: 46, marginBottom: 10 }}>🧭</div>
              {t(lang, "psycho_empty")}
            </div>
          )}

          {phase === "ready" && info && (
            <>
              <div
                style={{
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: 22,
                  padding: "26px 20px",
                  boxShadow: "var(--shadow)",
                  textAlign: "center",
                  position: "relative",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: "linear-gradient(150deg,rgba(139,92,246,.10),rgba(99,102,241,.10))",
                    pointerEvents: "none",
                  }}
                />
                <div
                  style={{
                    position: "relative",
                    width: 82,
                    height: 82,
                    margin: "0 auto",
                    borderRadius: 23,
                    background: "linear-gradient(135deg,#8b5cf6,#6366f1)",
                    display: "grid",
                    placeItems: "center",
                    boxShadow: "0 12px 28px rgba(139,92,246,.42)",
                  }}
                >
                  <Icon name="sparkle" color="#fff" size={34} />
                </div>
                <div style={{ position: "relative", fontSize: 23, fontWeight: 850, marginTop: 16 }}>
                  {info.name}
                </div>
                <p
                  style={{
                    position: "relative",
                    fontSize: 14,
                    lineHeight: 1.6,
                    color: "var(--muted)",
                    margin: "11px auto 0",
                    maxWidth: 340,
                  }}
                >
                  {info.introText}
                </p>
                <div
                  style={{
                    position: "relative",
                    display: "flex",
                    gap: 10,
                    justifyContent: "center",
                    marginTop: 16,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={chip}>
                    <Icon name="help" color="var(--muted)" size={13} />
                    {info.situationCount} {t(lang, "psycho_q_word")}
                  </span>
                  <span style={chip}>
                    <Icon name="sparkle" color="var(--muted)" size={13} />
                    {info.archetypes.length} {t(lang, "psycho_archetypes_word")}
                  </span>
                </div>
                <button
                  onClick={() => void start()}
                  disabled={busy}
                  style={{
                    position: "relative",
                    width: "100%",
                    marginTop: 22,
                    border: "none",
                    borderRadius: 15,
                    background: "linear-gradient(120deg,#8b5cf6,#6366f1)",
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: 15.5,
                    padding: 16,
                    cursor: "pointer",
                    opacity: busy ? 0.75 : 1,
                    boxShadow: "0 10px 24px rgba(139,92,246,.36)",
                  }}
                >
                  {busy ? t(lang, "loading") : t(lang, "psycho_start")}
                </button>
              </div>

              {/* Mumkin bo'lgan arxetiplar */}
              {info.archetypes.length > 0 && (
                <div
                  style={{
                    marginTop: 16,
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: 16,
                    padding: 14,
                    boxShadow: "var(--shadow)",
                  }}
                >
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: 800,
                      marginBottom: 6,
                      color: "var(--text)",
                    }}
                  >
                    {t(lang, "psycho_possible")}
                  </div>
                  {info.archetypes.map((a) => (
                    <div
                      key={a.key}
                      style={{
                        display: "flex",
                        gap: 11,
                        alignItems: "flex-start",
                        padding: "9px 0",
                        borderTop: "1px solid var(--border)",
                      }}
                    >
                      <span style={{ fontSize: 24, flex: "none", lineHeight: 1 }}>
                        {a.emoji || "•"}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: "var(--text)" }}>
                          {a.name}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            color: "var(--muted)",
                            marginTop: 2,
                            lineHeight: 1.4,
                          }}
                        >
                          {a.desc}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <p
                style={{
                  fontSize: 11.5,
                  color: "var(--muted)",
                  textAlign: "center",
                  marginTop: 14,
                  lineHeight: 1.5,
                }}
              >
                {t(lang, "psycho_disclaimer")}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const fill: CSSProperties = {
  position: "fixed",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  background: "var(--canvas)",
  color: "var(--text)",
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};
