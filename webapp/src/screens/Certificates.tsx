import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { getMyCertificates, issueCertificate } from "../api";
import type { CertificateItem } from "../types";

/**
 * Sertifikatlar ro'yxati — .dc.html spec `vals_certificates` + `isCertificates`
 * template (1709-1736) 1:1. Yuqorida ikki stat plitka (jami / PDF tayyor),
 * so'ng sertifikat kartalari (cap ikonka, nom, kod · sana) — "Ko'rish" diploma
 * ekranini, "Tekshirish" reyestr tekshiruvini ochadi.
 *
 * Real ma'lumot getMyCertificates'dan (pct/holder maydonlari yo'q — spec'даги
 * foiz badge o'rniga PDF holati ko'rsatiladi). "Sertifikat olish" tugmasi
 * issueCertificate() bilan eng so'nggi natijaga sertifikat rasmiylashtiradi.
 */

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toISOString().slice(0, 10);
  } catch {
    return iso;
  }
}

export function Certificates({
  lang,
  onView,
  onVerify,
}: {
  lang: Lang;
  onView: (cert: CertificateItem) => void;
  onVerify: (code: string) => void;
}) {
  const [certs, setCerts] = useState<CertificateItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function refresh() {
    setCerts(await getMyCertificates());
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function issue() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      await issueCertificate();
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const pdfCount = certs.filter((c) => c.hasPdf).length;

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "8px 16px 88px" }}>
      {/* STAT PLITKALAR */}
      <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
        <div
          style={{
            flex: 1,
            background: "linear-gradient(135deg,#10b981,#059669)",
            borderRadius: 16,
            padding: "14px 15px",
            color: "#fff",
            boxShadow: "0 8px 20px rgba(16,185,129,.28)",
          }}
        >
          <div style={{ fontSize: 26, fontWeight: 850, lineHeight: 1 }}>{certs.length}</div>
          <div style={{ fontSize: 11.5, opacity: 0.92, marginTop: 5 }}>
            {t(lang, "cert_obtained")}
          </div>
        </div>
        <div
          style={{
            flex: 1,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: "14px 15px",
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ fontSize: 26, fontWeight: 850, lineHeight: 1, color: "var(--cert)" }}>
            {pdfCount}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 5 }}>
            {t(lang, "cert_ready")}
          </div>
        </div>
      </div>

      {/* SERTIFIKAT OLISH */}
      <button
        onClick={() => void issue()}
        disabled={busy}
        style={{
          width: "100%",
          marginBottom: 14,
          border: "1px solid var(--border)",
          borderRadius: 13,
          background: "var(--surface)",
          color: "var(--cert)",
          fontWeight: 750,
          fontSize: 13.5,
          padding: 12,
          cursor: "pointer",
          opacity: busy ? 0.6 : 1,
          boxShadow: "var(--shadow)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          fontFamily: "inherit",
        }}
      >
        <Icon name="award" color="var(--cert)" size={17} />
        {busy ? t(lang, "loading") : t(lang, "cert_issue")}
      </button>

      {err && (
        <p style={{ fontSize: 12.5, color: "var(--live)", textAlign: "center", marginBottom: 10 }}>
          ⚠️ {err}
        </p>
      )}

      {certs.length === 0 && (
        <div
          style={{
            textAlign: "center",
            padding: "36px 0",
            color: "var(--faint)",
            fontSize: 13,
            lineHeight: 1.5,
          }}
        >
          <Icon
            name="award"
            color="var(--faint)"
            size={26}
            style={{ display: "block", margin: "0 auto 10px" }}
          />
          {t(lang, "no_certificates")}
        </div>
      )}

      {/* KARTALAR */}
      {certs.map((c) => (
        <div
          key={c.id}
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            padding: 15,
            marginBottom: 11,
            boxShadow: "var(--shadow)",
            animation: "mpRise .35s ease both",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
            <div
              style={{
                width: 46,
                height: 46,
                flex: "none",
                borderRadius: 13,
                background: "linear-gradient(135deg,#10b981,#059669)",
                display: "grid",
                placeItems: "center",
              }}
            >
              <Icon name="cap" color="#fff" size={24} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14.5, fontWeight: 750, lineHeight: 1.25 }}>{c.title}</div>
              <div style={{ fontSize: 11, color: "var(--faint)", marginTop: 2 }}>
                {c.code} · {fmtDate(c.issuedAt)}
                {c.score != null ? ` · ${c.score}%` : ""}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button
              onClick={() => onView(c)}
              style={{
                flex: 1,
                border: "none",
                borderRadius: 11,
                background: "var(--cert)",
                color: "#fff",
                fontWeight: 700,
                fontSize: 13,
                padding: 10,
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              {t(lang, "cert_view")}
            </button>
            <button
              onClick={() => onVerify(c.code)}
              style={{
                flex: 1,
                border: "1px solid var(--border)",
                borderRadius: 11,
                background: "var(--surface)",
                color: "var(--text)",
                fontWeight: 700,
                fontSize: 13,
                padding: 10,
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              🔍 {t(lang, "cert_verify")}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
