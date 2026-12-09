import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { apiUrl } from "../api";
import { haptic, shareViaTelegram, shareToStory, supportsShareToStory } from "../telegram";
import type { CertificateItem } from "../types";

/**
 * Sertifikat diplomasi — .dc.html spec `vals_certificate_view` + `isCertView`
 * template (1738-1785) 1:1. Ramkalangan oltin diploma: muhr (cap), egasi ismi,
 * kurs nomi, natija belgisi, REAL skanerlanadigan QR (server qrDataUrl — verify
 * URL'ini kodlaydi), berilgan sana + kod, tekshirish/PDF tugmalari.
 * `data-om-raster` — raster eksport uchun (spec bilan aynan).
 *
 * Egasi ismi + ball — server CertificateItem.holder/score'дан (real, backend
 * Faza 3c'da qo'shildi). QR — pseudo-naqsh EMAS, haqiqiy skanerlanadigan kod.
 */

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toISOString().slice(0, 10);
  } catch {
    return iso;
  }
}

export function CertificateView({
  lang,
  cert,
  onVerify,
}: {
  lang: Lang;
  cert: CertificateItem;
  onVerify: (code: string) => void;
}) {
  const holder = cert.holder?.trim() || cert.title;
  // №7: public verify havolasi (backend verifyUrl bilan bir xil qurilish) va
  // Story uchun HTTPS media — server REAL QR PNG'i (sir yo'q, faqat public sahifa).
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const verifyLink = `${origin}/certificates/${encodeURIComponent(cert.code)}/verify`;
  const qrPngUrl = `${origin}${apiUrl(`/api/v1/certificates/${encodeURIComponent(cert.code)}/qr.png`)}`;
  const corner = (pos: "tl" | "tr" | "bl" | "br") => {
    const base = { position: "absolute" as const, width: 20, height: 20 };
    const c = "#c8962a";
    if (pos === "tl")
      return {
        ...base,
        top: 9,
        left: 9,
        borderTop: `3px solid ${c}`,
        borderLeft: `3px solid ${c}`,
        borderRadius: "9px 0 0 0",
      };
    if (pos === "tr")
      return {
        ...base,
        top: 9,
        right: 9,
        borderTop: `3px solid ${c}`,
        borderRight: `3px solid ${c}`,
        borderRadius: "0 9px 0 0",
      };
    if (pos === "bl")
      return {
        ...base,
        bottom: 9,
        left: 9,
        borderBottom: `3px solid ${c}`,
        borderLeft: `3px solid ${c}`,
        borderRadius: "0 0 0 9px",
      };
    return {
      ...base,
      bottom: 9,
      right: 9,
      borderBottom: `3px solid ${c}`,
      borderRight: `3px solid ${c}`,
      borderRadius: "0 0 9px 0",
    };
  };

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "8px 16px 110px" }}>
      {/* DIPLOMA */}
      <div
        data-om-raster
        style={{
          position: "relative",
          background: "linear-gradient(160deg,#fdfbf6,#f5eedb)",
          borderRadius: 14,
          padding: "26px 20px 20px",
          boxShadow: "var(--shadow-lg)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 8,
            border: "2px solid #c8962a",
            borderRadius: 9,
            pointerEvents: "none",
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 13,
            border: "1px solid rgba(200,150,42,.38)",
            borderRadius: 6,
            pointerEvents: "none",
          }}
        />
        <div style={corner("tl")} />
        <div style={corner("tr")} />
        <div style={corner("bl")} />
        <div style={corner("br")} />

        <div style={{ position: "relative", textAlign: "center" }}>
          {/* SEAL */}
          <div
            style={{
              width: 60,
              height: 60,
              margin: "0 auto",
              borderRadius: "50%",
              background: "radial-gradient(circle at 50% 34%,#efc971,#c8962a)",
              display: "grid",
              placeItems: "center",
              boxShadow: "0 4px 12px rgba(200,150,42,.45)",
              border: "3px solid #fdfbf6",
            }}
          >
            <Icon name="cap" color="#fff" size={26} />
          </div>
          <div
            style={{
              fontSize: 15,
              fontWeight: 900,
              letterSpacing: 3,
              color: "#16233b",
              marginTop: 12,
            }}
          >
            OLIY MATEMATIKA TV
          </div>
          <div
            style={{
              fontSize: 9,
              letterSpacing: 3,
              color: "#c8962a",
              fontWeight: 800,
              marginTop: 3,
            }}
          >
            TA’LIM SERTIFIKATI
          </div>

          {/* DIVIDER */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              justifyContent: "center",
              margin: "14px 18px 0",
            }}
          >
            <div
              style={{
                flex: 1,
                height: 1,
                background: "linear-gradient(90deg,transparent,#c8962a)",
              }}
            />
            <div
              style={{ width: 6, height: 6, transform: "rotate(45deg)", background: "#c8962a" }}
            />
            <div
              style={{
                flex: 1,
                height: 1,
                background: "linear-gradient(90deg,#c8962a,transparent)",
              }}
            />
          </div>

          <div style={{ fontSize: 11, color: "#5b6675", fontStyle: "italic", marginTop: 12 }}>
            Ushbu sertifikat quyidagiga taqdim etiladi
          </div>
          <div
            style={{
              fontFamily: "Georgia,'Times New Roman',serif",
              fontSize: 23,
              fontWeight: 700,
              color: "#16233b",
              marginTop: 8,
              letterSpacing: ".3px",
            }}
          >
            {holder}
          </div>
          <div
            style={{
              width: 118,
              height: 1,
              background: "#c8962a",
              margin: "8px auto 0",
              opacity: 0.55,
            }}
          />

          <div style={{ fontSize: 11.5, color: "#5b6675", marginTop: 12, lineHeight: 1.5 }}>
            quyidagi kursni muvaffaqiyatli yakunlagani uchun:
          </div>
          <div
            style={{
              fontSize: 15,
              fontWeight: 800,
              color: "#16233b",
              marginTop: 5,
              lineHeight: 1.35,
            }}
          >
            “{cert.title}”
          </div>

          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              marginTop: 14,
              background: "#16233b",
              color: "#efc971",
              fontSize: 12.5,
              fontWeight: 800,
              padding: "7px 17px",
              borderRadius: 999,
            }}
          >
            ★{" "}
            {cert.score != null
              ? `${cert.score}% — ${t(lang, "cert_completed")}`
              : t(lang, "cert_completed")}
          </div>

          {/* QR (real, skanerlanadigan) + IMZO */}
          <div
            style={{
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "space-between",
              marginTop: 20,
              gap: 14,
            }}
          >
            <div style={{ textAlign: "center", flex: "none" }}>
              {cert.qrDataUrl ? (
                <img
                  src={cert.qrDataUrl}
                  alt="QR"
                  width={84}
                  height={84}
                  style={{ display: "block", margin: "0 auto", borderRadius: 4 }}
                />
              ) : (
                <div
                  style={{
                    width: 84,
                    height: 84,
                    margin: "0 auto",
                    background: "#f1f5f9",
                    borderRadius: 4,
                  }}
                />
              )}
              <div style={{ fontSize: 8, color: "#94a3b8", marginTop: 4, letterSpacing: ".5px" }}>
                {cert.qrDataUrl ? t(lang, "verify_cert").toUpperCase() : ""}
              </div>
            </div>
            <div style={{ textAlign: "center", flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontFamily: "Georgia,'Times New Roman',serif",
                  fontStyle: "italic",
                  fontSize: 18,
                  color: "#16233b",
                  lineHeight: 1,
                }}
              >
                Oliy Matematika TV
              </div>
              <div
                style={{ width: "88%", height: 1, background: "#c9b892", margin: "3px auto 4px" }}
              />
              <div style={{ fontSize: 8.5, color: "#94a3b8" }}>Ma’muriyat imzosi</div>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginTop: 15,
              paddingTop: 10,
              borderTop: "1px dashed #d9cba8",
            }}
          >
            <span style={{ fontSize: 9.5, color: "#94a3b8" }}>
              {t(lang, "issued")}: <b style={{ color: "#5b6675" }}>{fmtDate(cert.issuedAt)}</b>
            </span>
            <span
              style={{ fontSize: 9.5, fontWeight: 800, color: "#c8962a", letterSpacing: ".5px" }}
            >
              {cert.code}
            </span>
          </div>
        </div>
      </div>

      {/* TEKSHIRISH */}
      <button
        onClick={() => onVerify(cert.code)}
        style={{
          width: "100%",
          marginTop: 14,
          border: "none",
          borderRadius: 14,
          background: "var(--cert)",
          color: "#fff",
          fontWeight: 800,
          fontSize: 14.5,
          padding: 14,
          cursor: "pointer",
          boxShadow: "0 8px 20px rgba(16,185,129,.28)",
          fontFamily: "inherit",
        }}
      >
        🔍 {t(lang, "cert_verify")}
      </button>

      {/* PDF YUKLAB OLISH */}
      {cert.hasPdf && cert.pdfUrl ? (
        <a
          href={apiUrl(cert.pdfUrl)}
          target="_blank"
          rel="noreferrer"
          style={{
            display: "block",
            width: "100%",
            marginTop: 9,
            border: "1px solid var(--border)",
            borderRadius: 14,
            background: "var(--surface)",
            color: "var(--text)",
            fontWeight: 700,
            fontSize: 14,
            padding: 13,
            cursor: "pointer",
            textAlign: "center",
            boxSizing: "border-box",
          }}
        >
          ⤓ {t(lang, "download_pdf")}
        </a>
      ) : (
        <div
          style={{
            width: "100%",
            marginTop: 9,
            border: "1px solid var(--border)",
            borderRadius: 14,
            background: "var(--surface)",
            color: "var(--faint)",
            fontWeight: 700,
            fontSize: 14,
            padding: 13,
            textAlign: "center",
          }}
        >
          ⤓ {t(lang, "download_pdf")}
        </div>
      )}

      {/* №7: ULASHISH — chat/kanalga (t.me/share) va Story'ga (real QR PNG media) */}
      <div style={{ display: "flex", gap: 9, marginTop: 9 }}>
        <button
          onClick={() => {
            haptic("light");
            shareViaTelegram(verifyLink, t(lang, "share_cert_msg"));
          }}
          style={{
            flex: 1,
            border: "1px solid var(--border)",
            borderRadius: 14,
            background: "var(--surface)",
            color: "var(--text)",
            fontWeight: 700,
            fontSize: 14,
            padding: 13,
            cursor: "pointer",
            fontFamily: "inherit",
          }}
        >
          ↗ {t(lang, "share_word")}
        </button>
        {supportsShareToStory() && (
          <button
            onClick={() => {
              haptic("light");
              shareToStory(qrPngUrl, `${t(lang, "share_cert_msg")} ${verifyLink}`, {
                url: verifyLink,
              });
            }}
            style={{
              flex: 1,
              border: "1px solid var(--border)",
              borderRadius: 14,
              background: "var(--surface)",
              color: "var(--text)",
              fontWeight: 700,
              fontSize: 14,
              padding: 13,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            ◉ {t(lang, "share_story")}
          </button>
        )}
      </div>
    </div>
  );
}
