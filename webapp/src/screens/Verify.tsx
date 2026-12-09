import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { verifyCertificate } from "../api";

/**
 * Sertifikat tekshiruvi (public) — .dc.html spec `vals_verify` + `isVerify`
 * template (1787-1816) 1:1. QR + kod → spinner (mpSpin) → yashil
 * "haqiqiy" karta (egasi/nom/sana) yoki qizil "topilmadi" holati.
 *
 * verifyCertificate auth talab qilmaydi. Kod router'дан (start_param yoki
 * sertifikat kartasi) keladi; kod bo'lmasa qidiruv maydoni ko'rsatiladi.
 *
 * INTEGRITY: QR faqat serverdan REAL kelganda (res.qrDataUrl, real
 * skanerlanadigan — certificates.service.ts qrDataUrl()) ko'rsatiladi;
 * aks holda halol neytral joy-egasi (soxta QR-ko'rinishli naqsh EMAS).
 */

type Res = {
  valid: boolean;
  code: string;
  title?: string;
  holder?: string;
  score?: number | null;
  issuedAt?: string;
  qrDataUrl?: string | null;
};

function fmtDate(iso?: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toISOString().slice(0, 10);
  } catch {
    return iso;
  }
}

export function Verify({ lang, code }: { lang: Lang; code?: string }) {
  const [input, setInput] = useState(code ?? "");
  const [active, setActive] = useState(code ?? "");
  const [loading, setLoading] = useState(Boolean(code));
  const [res, setRes] = useState<Res | null>(null);

  async function run(c: string) {
    const q = c.trim();
    if (!q) return;
    setActive(q);
    setLoading(true);
    setRes(null);
    try {
      const r = await verifyCertificate(q);
      setRes(r);
    } catch {
      setRes({ valid: false, code: q });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (code) void run(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "18px 16px 88px" }}>
      {/* QR + KOD */}
      <div style={{ textAlign: "center" }}>
        {res?.valid && res.qrDataUrl ? (
          <img
            src={res.qrDataUrl}
            alt="QR"
            width={132}
            height={132}
            style={{ display: "block", margin: "0 auto", borderRadius: 10 }}
          />
        ) : (
          <div
            style={{
              width: 132,
              height: 132,
              margin: "0 auto",
              borderRadius: 10,
              background: "var(--surface-2)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <Icon name="shield" color="var(--faint)" size={40} />
          </div>
        )}
        <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 12 }}>
          {t(lang, "cert_no")}
        </div>
        <div style={{ fontSize: 15, fontWeight: 800, letterSpacing: 1, color: "var(--cert)" }}>
          {active || "—"}
        </div>
      </div>

      {/* KOD KIRITISH (agar kod berilmagan bo'lsa) */}
      {!code && (
        <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void run(input);
            }}
            placeholder={t(lang, "cert_no")}
            style={{
              flex: 1,
              border: "1px solid var(--border)",
              borderRadius: 12,
              padding: "12px 13px",
              fontSize: 14,
              background: "var(--surface)",
              color: "var(--text)",
              outline: "none",
              fontFamily: "inherit",
            }}
          />
          <button
            onClick={() => void run(input)}
            style={{
              border: "none",
              borderRadius: 12,
              background: "var(--cert)",
              color: "#fff",
              fontWeight: 800,
              fontSize: 14,
              padding: "0 18px",
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            {t(lang, "cert_verify")}
          </button>
        </div>
      )}

      {/* LOADING */}
      {loading && (
        <div
          style={{
            marginTop: 26,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
          }}
        >
          <div
            style={{
              width: 34,
              height: 34,
              border: "3px solid var(--surface-2)",
              borderTopColor: "var(--cert)",
              borderRadius: "50%",
              animation: "mpSpin .8s linear infinite",
            }}
          />
          <div style={{ color: "var(--muted)", fontSize: 13 }}>{t(lang, "verify_checking")}</div>
        </div>
      )}

      {/* NATIJA — HAQIQIY */}
      {!loading && res?.valid && (
        <>
          <div
            style={{
              marginTop: 20,
              background: "var(--surface)",
              border: "1px solid var(--green)",
              borderRadius: 18,
              overflow: "hidden",
              boxShadow: "var(--shadow)",
              animation: "mpPop .4s ease both",
            }}
          >
            <div
              style={{
                background: "linear-gradient(135deg,#22c55e,#15a34a)",
                padding: 18,
                textAlign: "center",
              }}
            >
              <div
                style={{
                  width: 56,
                  height: 56,
                  margin: "0 auto",
                  borderRadius: "50%",
                  background: "rgba(255,255,255,.2)",
                  display: "grid",
                  placeItems: "center",
                  border: "2px solid rgba(255,255,255,.5)",
                }}
              >
                <Icon name="shield" color="#fff" size={30} />
              </div>
              <div style={{ fontSize: 17, fontWeight: 850, color: "#fff", marginTop: 8 }}>
                {t(lang, "verify_valid")}
              </div>
              <div style={{ fontSize: 11, color: "rgba(255,255,255,.9)", marginTop: 2 }}>
                {t(lang, "verify_registry")}
              </div>
            </div>
            <div style={{ padding: 15, display: "flex", flexDirection: "column", gap: 11 }}>
              <Row label={t(lang, "verify_holder")} value={res.holder ?? "—"} />
              <Row label={t(lang, "verify_cert")} value={res.title ?? "—"} />
              {res.score != null && <Row label={t(lang, "st_correct")} value={`${res.score}%`} />}
              <Row label={t(lang, "verify_date")} value={fmtDate(res.issuedAt)} />
            </div>
          </div>
          <div
            style={{
              textAlign: "center",
              fontSize: 11,
              color: "var(--faint)",
              marginTop: 13,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
            }}
          >
            <Icon name="lock" color="var(--faint)" size={13} />
            {t(lang, "verify_footer")}
          </div>
        </>
      )}

      {/* NATIJA — TOPILMADI */}
      {!loading && res && !res.valid && (
        <div
          style={{
            marginTop: 20,
            background: "var(--surface)",
            border: "1px solid var(--live)",
            borderRadius: 18,
            overflow: "hidden",
            boxShadow: "var(--shadow)",
            animation: "mpPop .4s ease both",
          }}
        >
          <div
            style={{
              background: "linear-gradient(135deg,#ef4444,#dc2626)",
              padding: 18,
              textAlign: "center",
            }}
          >
            <div
              style={{
                width: 56,
                height: 56,
                margin: "0 auto",
                borderRadius: "50%",
                background: "rgba(255,255,255,.2)",
                display: "grid",
                placeItems: "center",
                border: "2px solid rgba(255,255,255,.5)",
              }}
            >
              <Icon name="xCircle" color="#fff" size={30} />
            </div>
            <div style={{ fontSize: 17, fontWeight: 850, color: "#fff", marginTop: 8 }}>
              {t(lang, "verify_invalid")}
            </div>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,.9)", marginTop: 2 }}>
              {res.code}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, gap: 12 }}>
      <span style={{ color: "var(--muted)", flex: "none" }}>{label}</span>
      <b style={{ textAlign: "right" }}>{value}</b>
    </div>
  );
}
