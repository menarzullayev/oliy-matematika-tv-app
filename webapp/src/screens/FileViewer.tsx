import { lazy, Suspense, useEffect, useState } from "react";
import { Icon } from "../icons";
import { getFileDownload, fileStreamUrl, deliverFile } from "../api";
import { openLink } from "../telegram";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import type { MaterialFileRef } from "../types";

// PDF.js render — lazy: pdfjs faqat PDF ochilganda yuklanadi (asosiy bundle kichik).
const PdfView = lazy(() => import("./PdfView").then((m) => ({ default: m.PdfView })));

/**
 * Fayl ko'ruvchi — .dc.html spec `isFileViewer` / `vals_file_viewer`
 * (1150-1207) 1:1. Immersive. Yuqorida fayl nomi + yopish/ortga.
 *
 * • PDF: <iframe src={streamUrl}> ramkalangan konteynerda + sahifa pager
 *   (vizual/best-effort — haqiqiy pdf sahifalash pdf.js talab qiladi, scope'dan
 *   tashqarida) + zoom % (iframe'ni transform:scale bilan kattalashtiradi).
 * • Video: <video controls src>.
 * • Audio: <audio controls> spec player ko'rinishi (katta ikonka kartasi).
 * • Yuklab olish tugmasi getFileDownload/fileStreamUrl signed url'iga.
 */

function typeOf(type: string): "pdf" | "video" | "audio" | "image" | "other" {
  const tp = (type || "").toLowerCase();
  if (tp === "pdf") return "pdf";
  if (tp === "video" || tp === "mp4") return "video";
  if (tp === "audio" || tp === "mp3") return "audio";
  if (tp === "image" || tp === "jpg" || tp === "jpeg" || tp === "png" || tp === "webp")
    return "image";
  return "other";
}

export function FileViewer({
  lang,
  file,
  onBack,
}: {
  lang: Lang;
  file: MaterialFileRef;
  onBack: () => void;
}) {
  const kind = typeOf(file.type);
  // [gibrid] Telegram-yetkazish fayllar o'z serverimizda stream QILINMAYDI — bot chatga yuboradi.
  const isTelegram = file.deliverVia === "telegram";
  // [A2/C1] Fayl fizik yuklanmagan bo'lsa (available===false) — URL so'ramaymiz,
  // halol "hali yuklanmagan" holatini ko'rsatamiz (soxta ko'ruvchi emas).
  const notUploaded = file.available === false;
  const [url, setUrl] = useState<string | null>(
    file.downloadUrl ? fileStreamUrl(file.downloadUrl) : null,
  );
  const [err, setErr] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [delivering, setDelivering] = useState(false);
  const [delivered, setDelivered] = useState(false);
  const [deliverErr, setDeliverErr] = useState(false);

  async function watchInTelegram() {
    if (delivering) return;
    setDelivering(true);
    setDeliverErr(false);
    try {
      await deliverFile(file.id);
      setDelivered(true);
    } catch {
      setDeliverErr(true);
    } finally {
      setDelivering(false);
    }
  }

  useEffect(() => {
    let alive = true;
    if (!url && !notUploaded && !isTelegram) {
      getFileDownload(file.id)
        .then((dl) => {
          if (alive) setUrl(fileStreamUrl(dl.url));
        })
        .catch(() => {
          if (alive) setErr(true);
        });
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [file.id]);

  const zoomBy = (d: number) => setZoom((z) => Math.max(50, Math.min(200, z + d)));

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
      {/* Header: ortga + fayl nomi */}
      <div
        style={{
          flex: "none",
          display: "flex",
          alignItems: "center",
          gap: 11,
          padding: "12px 16px",
          background: "var(--surface)",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <button
          onClick={onBack}
          aria-label={t(lang, "back")}
          style={{
            width: 36,
            height: 36,
            flex: "none",
            border: "none",
            borderRadius: 11,
            background: "var(--surface-2)",
            color: "var(--text)",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <Icon name="chevLeft" color="var(--text)" size={20} />
        </button>
        <div
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 14.5,
            fontWeight: 750,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {file.name}
        </div>
      </div>

      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "14px 16px 28px" }}>
          {/* [A2/C1] Fayl hali yuklanmagan — halol bo'sh holat (xato emas) */}
          {notUploaded && (
            <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--muted)" }}>
              <Icon
                name="doc"
                color="var(--faint)"
                size={30}
                style={{ display: "block", margin: "0 auto 10px" }}
              />
              <div style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "file_not_ready")}</div>
            </div>
          )}

          {!notUploaded && err && (
            <div style={{ textAlign: "center", padding: "36px 20px" }}>
              <Icon
                name="xCircle"
                color="#ef4444"
                size={28}
                style={{ display: "block", margin: "0 auto 10px" }}
              />
              <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>
                {t(lang, "file_load_err")}
              </div>
            </div>
          )}

          {/* ── Telegram-yetkazish (katta video/media — bot chatga yuboradi) ── */}
          {!notUploaded && isTelegram && (
            <div
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 16,
                padding: "26px 20px",
                boxShadow: "var(--shadow)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 16,
                textAlign: "center",
              }}
            >
              <div
                style={{
                  width: 84,
                  height: 84,
                  borderRadius: 22,
                  background: "linear-gradient(135deg,#2AABEE,#3b82f6)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon
                  name={file.type === "audio" ? "headphones" : "video"}
                  color="#fff"
                  size={38}
                />
              </div>
              <div style={{ fontSize: 14.5, fontWeight: 750 }}>{file.name}</div>
              {delivered ? (
                <div
                  style={{
                    fontSize: 13,
                    color: "var(--green-d, #16a34a)",
                    fontWeight: 700,
                    lineHeight: 1.5,
                  }}
                >
                  ✅ {t(lang, "tg_delivered")}
                </div>
              ) : (
                <>
                  <p
                    style={{
                      fontSize: 12.5,
                      color: "var(--muted)",
                      lineHeight: 1.5,
                      maxWidth: 300,
                      margin: 0,
                    }}
                  >
                    {t(lang, "tg_deliver_hint")}
                  </p>
                  <button
                    onClick={() => void watchInTelegram()}
                    disabled={delivering}
                    style={{
                      width: "100%",
                      border: "none",
                      borderRadius: 14,
                      background: "linear-gradient(120deg,#2AABEE,#3b82f6)",
                      color: "#fff",
                      fontWeight: 800,
                      fontSize: 14.5,
                      padding: 14,
                      cursor: "pointer",
                      opacity: delivering ? 0.75 : 1,
                      boxShadow: "0 8px 20px rgba(42,171,238,.3)",
                    }}
                  >
                    {delivering ? t(lang, "loading") : t(lang, "tg_watch")}
                  </button>
                  {deliverErr && (
                    <div
                      style={{ fontSize: 12, color: "#ef4444", fontWeight: 700, lineHeight: 1.5 }}
                    >
                      {t(lang, "tg_deliver_locked")}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ── PDF ── */}
          {!notUploaded && !err && !isTelegram && kind === "pdf" && (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-end",
                  gap: 10,
                  marginBottom: 12,
                }}
              >
                <div
                  role="group"
                  aria-label={t(lang, "zoom_reset")}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 2,
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: 11,
                    padding: 4,
                    boxShadow: "var(--shadow)",
                  }}
                >
                  <button onClick={() => zoomBy(-25)} aria-label="−" style={zoomBtn}>
                    −
                  </button>
                  <span
                    style={{ fontSize: 11.5, fontWeight: 750, minWidth: 44, textAlign: "center" }}
                  >
                    {zoom}%
                  </span>
                  <button onClick={() => zoomBy(25)} aria-label="+" style={zoomBtn}>
                    +
                  </button>
                  <button
                    onClick={() => setZoom(100)}
                    aria-label={t(lang, "zoom_reset")}
                    style={zoomBtn}
                  >
                    <Icon name="refresh" color="var(--text)" size={15} />
                  </button>
                </div>
              </div>

              <div
                style={{
                  background: "var(--surface-2)",
                  borderRadius: 14,
                  padding: "12px 10px",
                  overflow: "auto",
                  minHeight: 460,
                }}
              >
                {/* PDF.js bilan canvas-render — Telegram webview'da native plugin
                    shart emas, har joyda ishlaydi. */}
                {url ? (
                  <Suspense
                    fallback={
                      <div
                        style={{
                          display: "grid",
                          placeItems: "center",
                          minHeight: 440,
                          color: "var(--faint)",
                        }}
                      >
                        {t(lang, "loading")}
                      </div>
                    }
                  >
                    <PdfView url={url} zoom={zoom} lang={lang} onError={() => setErr(true)} />
                  </Suspense>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      placeItems: "center",
                      minHeight: 440,
                      color: "var(--faint)",
                    }}
                  >
                    {t(lang, "loading")}
                  </div>
                )}
              </div>

              {/* [C5/P3] Soxta pager olib tashlandi. Telegram (ayniqsa Desktop)
                  webview iframe ichida PDF'ni ko'rsatmasligi mumkin — shu bois DOIM
                  katta "To'liq ochish" (openLink) CTA + halol izoh beramiz. */}
              {url && (
                <>
                  <button
                    onClick={() => openLink(url)}
                    style={{
                      width: "100%",
                      marginTop: 14,
                      border: "none",
                      borderRadius: 13,
                      background: "var(--brand)",
                      color: "#fff",
                      fontWeight: 800,
                      fontSize: 14,
                      padding: 13,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                      boxShadow: "0 8px 20px rgba(42,171,238,.28)",
                      fontFamily: "inherit",
                    }}
                  >
                    <Icon name="eye" color="#fff" size={17} />
                    {t(lang, "open_new_tab")}
                  </button>
                </>
              )}
            </>
          )}

          {/* ── Video ── */}
          {!notUploaded &&
            !err &&
            !isTelegram &&
            kind === "video" &&
            (url ? (
              <video
                controls
                playsInline
                preload="metadata"
                src={url}
                onError={() => setErr(true)}
                style={{
                  width: "100%",
                  borderRadius: 16,
                  background: "#0b0f14",
                  boxShadow: "var(--shadow)",
                  maxHeight: "70vh",
                }}
              />
            ) : (
              <div
                style={{
                  height: 230,
                  borderRadius: 16,
                  background: "linear-gradient(135deg,#1e293b,#0b0f14)",
                  display: "grid",
                  placeItems: "center",
                  color: "#fff",
                }}
              >
                {t(lang, "loading")}
              </div>
            ))}

          {/* ── Audio ── */}
          {!notUploaded && !err && !isTelegram && kind === "audio" && (
            <div
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 16,
                padding: "26px 20px",
                boxShadow: "var(--shadow)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 18,
              }}
            >
              <div
                style={{
                  width: 96,
                  height: 96,
                  borderRadius: 24,
                  background: "var(--material)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon name="headphones" color="#fff" size={42} />
              </div>
              <div style={{ width: "100%", textAlign: "center", fontSize: 13.5, fontWeight: 700 }}>
                {file.name}
              </div>
              {url ? (
                <audio
                  controls
                  preload="metadata"
                  src={url}
                  onError={() => setErr(true)}
                  style={{ width: "100%" }}
                />
              ) : (
                <div style={{ color: "var(--faint)", fontSize: 12 }}>{t(lang, "loading")}</div>
              )}
            </div>
          )}

          {/* ── Rasm ── */}
          {!notUploaded && !err && !isTelegram && kind === "image" && (
            <div
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 16,
                padding: 12,
                boxShadow: "var(--shadow)",
                textAlign: "center",
              }}
            >
              {url ? (
                <img
                  src={url}
                  alt={file.name}
                  onError={() => setErr(true)}
                  style={{
                    maxWidth: "100%",
                    height: "auto",
                    borderRadius: 10,
                    display: "block",
                    margin: "0 auto",
                  }}
                />
              ) : (
                <div style={{ color: "var(--faint)", fontSize: 12, padding: 24 }}>
                  {t(lang, "loading")}
                </div>
              )}
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 10 }}>{file.name}</div>
            </div>
          )}

          {/* ── Boshqa turlar ── */}
          {!notUploaded && !err && !isTelegram && kind === "other" && (
            <div
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 16,
                padding: 26,
                boxShadow: "var(--shadow)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 14,
              }}
            >
              <div
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: 18,
                  background: "var(--surface-2)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon name="doc" color="var(--muted)" size={32} />
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 700, textAlign: "center" }}>
                {file.name}
              </div>
            </div>
          )}

          {/* Yuklab olish — [B5/O6] TMA'da <a> no-op, Telegram.WebApp.openLink() */}
          {!notUploaded && !err && (
            <button
              onClick={() => url && openLink(url)}
              disabled={!url}
              aria-disabled={!url}
              style={{
                width: "100%",
                marginTop: 14,
                border: "1px solid var(--border)",
                borderRadius: 12,
                background: "var(--surface)",
                color: "var(--brand)",
                fontWeight: 750,
                fontSize: 13.5,
                padding: 12,
                cursor: url ? "pointer" : "default",
                opacity: url ? 1 : 0.5,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                boxShadow: "var(--shadow)",
                boxSizing: "border-box",
                fontFamily: "inherit",
              }}
            >
              <Icon name="download" color="var(--brand)" size={17} />
              {t(lang, "download")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const zoomBtn = {
  width: 30,
  height: 30,
  border: "none",
  background: "transparent",
  borderRadius: 8,
  cursor: "pointer",
  color: "var(--text)",
  fontSize: 17,
  display: "grid",
  placeItems: "center",
  fontFamily: "inherit",
} as const;
