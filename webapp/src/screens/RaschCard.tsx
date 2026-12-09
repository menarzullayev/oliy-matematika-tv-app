import { useEffect, useState } from "react";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { adminCall } from "../api";

/**
 * Rasch ball + oddiy tilda tushuntirish (REQ-002 / FR2). Ma'lumot yetarli bo'lmasa HALOL
 * "ishonchsiz" holat ko'rsatiladi (zaxira foiz bilan) — o'ylab topilgan ball yo'q.
 * Daraja chegaralari rasmiy manba bilan tasdiqlanmagan — bu ham ochiq aytiladi.
 */
interface RaschData {
  score: number;
  maxScore: number;
  grade: string;
  reliable: boolean;
  fallbackPercentage: number;
  explanation: {
    summary: string;
    steps: string[];
    pointsToNextGrade: number | null;
    nextGrade: string | null;
  };
}

export function RaschCard({ lang, attemptId }: { lang: Lang; attemptId: string }) {
  const [d, setD] = useState<RaschData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    adminCall<RaschData>("GET", `/attempts/${attemptId}/rasch`)
      .then(setD)
      .catch(() => setFailed(true));
  }, [attemptId]);
  if (failed || !d) return null; // xato toast orqali (api.ts); kartani jim yashiramiz
  return (
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 16,
        padding: 14,
        margin: "14px 0",
        boxShadow: "var(--shadow)",
      }}
    >
      <div style={{ fontSize: 12, color: "var(--muted)", fontWeight: 700 }}>
        {t(lang, "rc_title")}
      </div>
      {d.reliable ? (
        <div style={{ fontSize: 26, fontWeight: 850, margin: "2px 0 6px" }}>
          {d.score} / {d.maxScore}{" "}
          <span style={{ fontSize: 16, color: "var(--live)" }}>{d.grade}</span>
        </div>
      ) : (
        <div style={{ fontSize: 13, fontWeight: 700, margin: "4px 0 6px", color: "#f59e0b" }}>
          {t(lang, "rc_unreliable")} ({d.fallbackPercentage}%)
        </div>
      )}
      {d.reliable && (
        <>
          <div style={{ fontSize: 13.5, lineHeight: 1.45, marginBottom: 6 }}>
            {d.explanation.summary}
          </div>
          <ol style={{ paddingLeft: 18, margin: 0, fontSize: 12.5, lineHeight: 1.45 }}>
            {d.explanation.steps.map((s, i) => (
              <li key={i} style={{ marginBottom: 4 }}>
                {s}
              </li>
            ))}
          </ol>
        </>
      )}
      {/* Ishonchsiz holatda server qadamlari kalibrlangan ma'lumotga tayanadi — chalg'itmaslik uchun ko'rsatilmaydi. */}
      {d.reliable && d.explanation.pointsToNextGrade != null && d.explanation.nextGrade && (
        <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 8 }}>
          {t(lang, "rc_next")} {d.explanation.nextGrade}: +{d.explanation.pointsToNextGrade}
        </div>
      )}
      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 8 }}>
        {t(lang, "rc_unofficial")}
      </div>
    </div>
  );
}
