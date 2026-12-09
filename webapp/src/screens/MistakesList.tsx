import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { getPracticeMistakes } from "../api";
import type { MistakesBank } from "../types";

/**
 * [PAST] Xatolar banki ro'yxati — GET /practice/mistakes o'lik endpoint edi
 * (backend tayyor, client chaqiruvchi yo'q). Endi foydalanuvchi o'z xatolarini
 * ko'radi va shu yerdan mashq sessiyasini boshlaydi.
 * Halollik: to'g'ri javob KO'RSATILMAYDI — faqat savol matni va mavzusi.
 */
export function MistakesList({
  lang,
  onStart,
  onBack,
}: {
  lang: Lang;
  onStart: () => void;
  onBack: () => void;
}) {
  const [bank, setBank] = useState<MistakesBank | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void getPracticeMistakes(lang)
      .then((b) => {
        if (alive) setBank(b);
      })
      .catch(() => {
        if (alive) setBank(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [lang, tick]);

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "6px 16px 24px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 14 }}>
        <Icon name="target" color="var(--live)" size={19} />
        <span style={{ flex: 1, fontSize: 17, fontWeight: 850 }}>{t(lang, "mist_page_title")}</span>
        {bank && bank.total > 0 && (
          <span style={{ fontSize: 12, fontWeight: 800, color: "var(--muted)" }}>{bank.total}</span>
        )}
      </div>

      {loading && (
        <div
          style={{ textAlign: "center", padding: "40px 20px", color: "var(--faint)", fontSize: 13 }}
        >
          {t(lang, "loading")}
        </div>
      )}

      {!loading && !bank && (
        <div style={{ textAlign: "center", padding: "36px 20px" }}>
          <Icon name="xCircle" color="#ef4444" size={28} />
          <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 10 }}>
            {t(lang, "err_load")}
          </div>
          <button
            onClick={() => setTick((n) => n + 1)}
            style={{
              marginTop: 13,
              border: "none",
              borderRadius: 12,
              background: "var(--brand)",
              color: "#fff",
              fontWeight: 800,
              fontSize: 13,
              padding: "10px 20px",
              cursor: "pointer",
            }}
          >
            {t(lang, "err_retry")}
          </button>
        </div>
      )}

      {!loading && bank && bank.items.length === 0 && (
        <div
          style={{ textAlign: "center", padding: "40px 20px", color: "var(--muted)", fontSize: 13 }}
        >
          🎯 {t(lang, "mist_page_empty")}
        </div>
      )}

      {!loading && bank && bank.items.length > 0 && (
        <>
          {bank.premiumLimited && (
            <div
              style={{
                fontSize: 11.5,
                color: "var(--muted)",
                background: "var(--surface-2)",
                borderRadius: 11,
                padding: "9px 12px",
                marginBottom: 12,
              }}
            >
              {t(lang, "mist_page_limited", { n: String(bank.shown) })}
            </div>
          )}
          <button
            onClick={onStart}
            style={{
              width: "100%",
              border: "none",
              borderRadius: 14,
              background: "var(--brand)",
              color: "#fff",
              fontWeight: 800,
              fontSize: 14.5,
              padding: 13,
              cursor: "pointer",
              marginBottom: 14,
              boxShadow: "0 8px 20px rgba(42,171,238,.26)",
            }}
          >
            {t(lang, "prac_start")} ({bank.shown})
          </button>
          {bank.items.map((it, ix) => (
            <div
              key={it.questionId}
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: 13,
                marginBottom: 9,
                boxShadow: "var(--shadow)",
              }}
            >
              <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <span
                  style={{
                    flex: "none",
                    width: 22,
                    height: 22,
                    borderRadius: 999,
                    background: "var(--wrong-bg)",
                    color: "var(--live)",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 11,
                    fontWeight: 900,
                  }}
                >
                  {ix + 1}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 650, lineHeight: 1.45 }}>
                    {it.content}
                  </div>
                  {it.topicName && (
                    <div style={{ fontSize: 10.5, color: "var(--faint)", marginTop: 4 }}>
                      🏷 {it.topicName}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </>
      )}

      <button
        onClick={onBack}
        style={{
          width: "100%",
          marginTop: 12,
          border: "none",
          borderRadius: 13,
          background: "var(--surface-2)",
          color: "var(--text)",
          fontWeight: 700,
          fontSize: 13.5,
          padding: 12,
          cursor: "pointer",
        }}
      >
        {t(lang, "back")}
      </button>
    </div>
  );
}
