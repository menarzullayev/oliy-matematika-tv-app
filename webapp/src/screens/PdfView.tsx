import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { t } from "../i18n";
import type { Lang } from "../i18n";

/**
 * [Foydalanuvchi so'rovi] PDF'ni Mini App ICHIDA ko'rsatish — Telegram webview'da
 * native PDF plugin yo'q (iframe bo'sh qolardi), shuning uchun PDF.js JavaScript
 * orqali har sahifani <canvas> ga render qilamiz (plugin shart emas, har joyda
 * ishlaydi). Signed URL header-siz ochiladi (K1 tuzatilgan) → pdf.js fetch qiladi.
 *
 * Lazy: FileViewer bu komponentni React.lazy bilan yuklaydi — pdfjs (~katta)
 * faqat PDF ochilganda bundle'dan keladi, asosiy bundle kichik qoladi.
 */
pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export function PdfView({
  url,
  zoom,
  lang,
  onError,
}: {
  url: string;
  zoom: number;
  lang: Lang;
  onError?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;
    setStatus("loading");

    (async () => {
      try {
        const doc = await pdfjsLib.getDocument({ url }).promise;
        if (cancelled) return;
        host.innerHTML = "";
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssWidth = Math.max(240, host.clientWidth || 320);
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          if (cancelled) return;
          const base = cssWidth / page.getViewport({ scale: 1 }).width;
          const scale = base * (zoom / 100) * dpr;
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
          canvas.style.height = "auto";
          canvas.style.display = "block";
          canvas.style.margin = "0 auto 10px";
          canvas.style.borderRadius = "6px";
          canvas.style.background = "#fff";
          canvas.style.boxShadow = "0 6px 20px rgba(0,0,0,.16)";
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          host.appendChild(canvas);
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          if (cancelled) return;
        }
        if (!cancelled) setStatus("ready");
      } catch {
        if (!cancelled) {
          setStatus("error");
          onError?.();
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [url, zoom]);

  return (
    <div style={{ width: "100%", overflowX: "auto" }}>
      {status === "loading" && (
        <div
          style={{
            display: "grid",
            placeItems: "center",
            minHeight: 440,
            color: "var(--faint)",
            fontSize: 13,
          }}
        >
          {t(lang, "loading")}
        </div>
      )}
      {status === "error" && (
        <div
          style={{ textAlign: "center", padding: "36px 20px", color: "var(--muted)", fontSize: 13 }}
        >
          {t(lang, "file_load_err")}
        </div>
      )}
      <div ref={hostRef} style={{ display: status === "ready" ? "block" : "none" }} />
    </div>
  );
}
