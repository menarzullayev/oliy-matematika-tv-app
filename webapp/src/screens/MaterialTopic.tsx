import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import type { MaterialFileRef, MaterialTopicDetail } from "../types";

/**
 * Mavzu fayllari — .dc.html spec `isMaterialTopic` / `vals_material_topic`
 * (1210-1297) 1:1. Yuqorida sarlavha kartasi (N-MAVZU + nom + fayl chip),
 * premium bo'lsa lock banner, so'ng fayllar TUR bo'yicha guruhlangan
 * (PDF / Video / Audio / Hujjat) — har guruh ikonka + son sarlavha,
 * fayl qatorlari: tur ikonka, nom, o'lcham (fmtSize), ochish/yuklash amali,
 * hasAccess=false bo'lsa 🔒 qulf. Pastida "Mavzu bo'yicha test" havolasi.
 *
 * Immersive full-screen (CourseDetail naqshi) — o'z ortga tugmasi bilan.
 */

function fmtSize(bytes: number): string {
  if (bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type GroupKind = "pdf" | "video" | "audio" | "image" | "doc";

const GROUPS: {
  kind: GroupKind;
  icon: string;
  color: string;
  action: string;
  labelKey: string;
}[] = [
  { kind: "pdf", icon: "doc", color: "#ef4444", action: "eye", labelKey: "pdf_files" },
  { kind: "video", icon: "video", color: "#8b5cf6", action: "play", labelKey: "video_files" },
  {
    kind: "audio",
    icon: "headphones",
    color: "var(--material)",
    action: "play",
    labelKey: "audio_files",
  },
  { kind: "image", icon: "grid", color: "#0ea5e9", action: "eye", labelKey: "image_files" },
  { kind: "doc", icon: "doc", color: "var(--muted)", action: "download", labelKey: "doc_files" },
];

/** Fayl turini guruhga xaritalash (noma'lum → doc). */
function groupOf(type: string): GroupKind {
  const tp = (type || "").toLowerCase();
  if (tp === "pdf") return "pdf";
  if (tp === "video" || tp === "mp4") return "video";
  if (tp === "audio" || tp === "mp3") return "audio";
  if (tp === "image" || /^(jpg|jpeg|png|webp|gif)$/.test(tp)) return "image";
  return "doc";
}

export function MaterialTopic({
  lang,
  topic,
  onBack,
  onOpenFile,
  onGoTests,
  onUpgrade,
}: {
  lang: Lang;
  topic: MaterialTopicDetail;
  onBack: (moduleId: string) => void;
  onOpenFile?: (file: MaterialFileRef) => void;
  onGoTests?: () => void;
  onUpgrade?: () => void;
}) {
  const access = topic.hasAccess;
  const files = [...topic.files].sort((a, b) => a.order - b.order);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--canvas)",
        color: "var(--text)",
        fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
      }}
    >
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 120px" }}>
          {/* Ortga */}
          <button
            onClick={() => onBack(topic.moduleId)}
            aria-label={t(lang, "back")}
            style={{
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
            }}
          >
            <Icon name="chevLeft" color="var(--text)" size={21} />
          </button>

          {/* Sarlavha kartasi */}
          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 16,
              padding: 16,
              boxShadow: "var(--shadow)",
              marginBottom: 16,
              animation: "mpRise .3s ease both",
            }}
          >
            <div
              style={{
                fontSize: 11,
                fontWeight: 800,
                color: "var(--material)",
                letterSpacing: ".5px",
              }}
            >
              {topic.order}-{t(lang, "topics_count").toUpperCase()}
            </div>
            <div style={{ fontSize: 16, fontWeight: 800, marginTop: 4, lineHeight: 1.35 }}>
              {topic.name}
            </div>
            <div style={{ display: "flex", gap: 7, marginTop: 11, flexWrap: "wrap" }}>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  fontSize: 11,
                  fontWeight: 700,
                  color: "var(--muted)",
                  background: "var(--surface-2)",
                  padding: "4px 10px",
                  borderRadius: 999,
                }}
              >
                <Icon name="doc" color="var(--muted)" size={12} />
                {files.length} {t(lang, "files_count")}
              </span>
            </div>
          </div>

          {/* [B7/O10] Premium lock banner — endi bosiluvchi CTA (Premium oqimiga). */}
          {!access && (
            <button
              onClick={() => onUpgrade?.()}
              disabled={!onUpgrade}
              style={{
                width: "100%",
                textAlign: "left",
                marginBottom: 16,
                padding: 13,
                borderRadius: 14,
                background: "rgba(245,158,11,.12)",
                border: "1px solid rgba(245,158,11,.28)",
                display: "flex",
                alignItems: "center",
                gap: 11,
                cursor: onUpgrade ? "pointer" : "default",
                fontFamily: "inherit",
              }}
            >
              <span
                style={{
                  display: "grid",
                  placeItems: "center",
                  width: 34,
                  height: 34,
                  flex: "none",
                  borderRadius: 11,
                  background: "linear-gradient(135deg,#fcd34d,#f59e0b)",
                  boxShadow: "0 4px 12px rgba(245,158,11,.4)",
                }}
              >
                <Icon name="lock" color="#7c2d12" size={18} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span
                  style={{ display: "block", fontSize: 12.5, color: "#b45309", fontWeight: 700 }}
                >
                  {t(lang, "material_locked_msg")}
                </span>
                {onUpgrade && (
                  <span
                    style={{
                      display: "block",
                      fontSize: 11.5,
                      color: "#b45309",
                      fontWeight: 800,
                      marginTop: 3,
                    }}
                  >
                    {t(lang, "material_unlock_cta")} →
                  </span>
                )}
              </span>
            </button>
          )}

          {files.length === 0 && (
            <p style={{ opacity: 0.6, textAlign: "center", padding: "12px 0" }}>
              {t(lang, "no_files")}
            </p>
          )}

          {/* Tur bo'yicha guruhlar */}
          {GROUPS.map((g) => {
            const gFiles = files.filter((f) => groupOf(f.type) === g.kind);
            if (gFiles.length === 0) return null;
            return (
              <div key={g.kind} style={{ marginBottom: 18 }}>
                <div
                  style={{ display: "flex", alignItems: "center", gap: 8, margin: "2px 2px 11px" }}
                >
                  <Icon name={g.icon} color={g.color} size={17} />
                  <span style={{ fontSize: 13.5, fontWeight: 800 }}>{t(lang, g.labelKey)}</span>
                  <span style={{ fontSize: 12, color: "var(--faint)", fontWeight: 700 }}>
                    ({gFiles.length})
                  </span>
                </div>
                {gFiles.map((f) => {
                  const sz = fmtSize(f.sizeBytes);
                  const soft = g.color.startsWith("var")
                    ? "var(--surface-2)"
                    : softColor(g.color, 0.12);
                  return (
                    <button
                      key={f.id}
                      onClick={() => (access ? onOpenFile?.(f) : onUpgrade?.())}
                      disabled={!access && !onUpgrade}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        background: "var(--surface)",
                        border: "1px solid var(--border)",
                        borderRadius: 13,
                        padding: 12,
                        marginBottom: 9,
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        cursor: access || onUpgrade ? "pointer" : "default",
                        opacity: access ? 1 : 0.55,
                        boxShadow: "var(--shadow)",
                        fontFamily: "inherit",
                      }}
                    >
                      <div
                        style={{
                          width: 40,
                          height: 40,
                          flex: "none",
                          borderRadius: 11,
                          background: soft,
                          display: "grid",
                          placeItems: "center",
                        }}
                      >
                        <Icon name={g.icon} color={g.color} size={19} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 12.5,
                            fontWeight: 700,
                            lineHeight: 1.35,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {f.name}
                        </div>
                        <div
                          style={{
                            fontSize: 10.5,
                            color: "var(--muted)",
                            fontWeight: 600,
                            marginTop: 2,
                          }}
                        >
                          {g.kind.toUpperCase()}
                          {sz ? ` · ${sz}` : ""}
                        </div>
                      </div>
                      {/* Amal / lock */}
                      {access ? (
                        <Icon name={g.action} color={g.color} size={18} style={{ flex: "none" }} />
                      ) : (
                        <span
                          style={{
                            display: "grid",
                            placeItems: "center",
                            width: 22,
                            height: 22,
                            flex: "none",
                            borderRadius: 999,
                            background: "linear-gradient(135deg,#fcd34d,#f59e0b)",
                            boxShadow: "0 2px 6px rgba(245,158,11,.5)",
                          }}
                        >
                          <Icon name="lock" color="#7c2d12" size={11} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}

          {/* Mavzu bo'yicha test havolasi */}
          {onGoTests && (
            <button
              onClick={onGoTests}
              style={{
                width: "100%",
                marginTop: 4,
                background: "rgba(20,184,166,.1)",
                border: "1px dashed var(--material)",
                borderRadius: 14,
                padding: 14,
                display: "flex",
                alignItems: "center",
                gap: 11,
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              <div
                style={{
                  width: 38,
                  height: 38,
                  flex: "none",
                  borderRadius: 11,
                  background: "var(--material)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon name="tests" color="#fff" size={19} />
              </div>
              <div style={{ flex: 1, textAlign: "left" }}>
                <div style={{ fontSize: 13.5, fontWeight: 750, color: "var(--material)" }}>
                  {t(lang, "topic_test")}
                </div>
                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 1 }}>
                  {t(lang, "topic_reinforce")}
                </div>
              </div>
              <Icon name="chevRight" color="var(--material)" size={18} style={{ flex: "none" }} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
