import { useEffect, useState, type CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { getWeeklyPrize } from "../api";
import type { WeeklyPrize } from "../types";

/**
 * [haftalik mukofot] Aralash-ball reytingi + top-3 pul mukofoti. Referal ustun ball
 * beradi (do'st FAOL bo'lganda), test sifati kam. Halol: pul o'chiq bo'lsa ochiq aytadi.
 */

const MEDAL = ["🥇", "🥈", "🥉"];

function money(n: number): string {
  return n.toLocaleString("ru-RU") + " so'm";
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

export function PrizeBoard({
  lang,
  userId,
  onBack,
  onInvite,
}: {
  lang: Lang;
  userId: string;
  onBack: () => void;
  onInvite: () => void;
}) {
  const [data, setData] = useState<WeeklyPrize | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let alive = true;
    void getWeeklyPrize()
      .then((d) => alive && (setData(d), setPhase("ready")))
      .catch(() => alive && setPhase("error"));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 96px" }}>
          <button
            onClick={onBack}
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

          {/* Mukofot hero */}
          <div
            style={{
              background: "linear-gradient(135deg,#f59e0b,#ef4444)",
              borderRadius: 20,
              padding: "20px 18px",
              color: "#fff",
              boxShadow: "0 12px 28px rgba(245,158,11,.35)",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: 34 }}>🏆</div>
            <div style={{ fontSize: 19, fontWeight: 850, marginTop: 4 }}>
              {t(lang, "prize_title")}
            </div>
            <div style={{ fontSize: 12.5, opacity: 0.92, marginTop: 4, lineHeight: 1.5 }}>
              {t(lang, "prize_sub")}
            </div>
            {data && (
              <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 14 }}>
                {data.prizes.map((p, i) => (
                  <div
                    key={i}
                    style={{
                      flex: 1,
                      background: "rgba(255,255,255,.16)",
                      borderRadius: 12,
                      padding: "9px 4px",
                    }}
                  >
                    <div style={{ fontSize: 17 }}>{MEDAL[i]}</div>
                    <div style={{ fontSize: 12, fontWeight: 800, marginTop: 2 }}>
                      {p.toLocaleString("ru-RU")}
                    </div>
                    <div style={{ fontSize: 9, opacity: 0.85 }}>so'm</div>
                  </div>
                ))}
              </div>
            )}
            {data && !data.enabled && (
              <div
                style={{
                  fontSize: 11,
                  marginTop: 10,
                  background: "rgba(0,0,0,.16)",
                  borderRadius: 8,
                  padding: "6px 8px",
                }}
              >
                {t(lang, "prize_disabled")}
              </div>
            )}
          </div>

          {/* Qanday ball to'planadi */}
          <div
            style={{
              marginTop: 14,
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: 13,
              boxShadow: "var(--shadow)",
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 7 }}>
              {t(lang, "prize_how")}
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.6 }}>
              <div>👥 {t(lang, "prize_how_ref")}</div>
              <div>📝 {t(lang, "prize_how_test")}</div>
            </div>
            <button
              onClick={onInvite}
              style={{
                width: "100%",
                marginTop: 11,
                border: "none",
                borderRadius: 12,
                background: "var(--accent, #8b5cf6)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 13.5,
                padding: 12,
                cursor: "pointer",
              }}
            >
              👥 {t(lang, "prize_invite")}
            </button>
          </div>

          {/* Mening o'rnim */}
          {data && (
            <div
              style={{
                marginTop: 12,
                background: "var(--surface-2)",
                borderRadius: 12,
                padding: "11px 14px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span style={{ fontSize: 12.5, color: "var(--muted)", fontWeight: 700 }}>
                {t(lang, "prize_my_rank")}
              </span>
              <span style={{ fontSize: 14, fontWeight: 850, color: "var(--text)" }}>
                {data.myRank ? `#${data.myRank}` : "—"} · {data.myScore} {t(lang, "prize_pts")}
              </span>
            </div>
          )}

          {/* Reyting */}
          <div style={{ marginTop: 14 }}>
            {phase === "loading" && (
              <div style={{ textAlign: "center", color: "var(--muted)", padding: "24px 0" }}>
                {t(lang, "loading")}
              </div>
            )}
            {phase === "error" && (
              <div style={{ textAlign: "center", color: "var(--muted)", padding: "24px 0" }}>
                {t(lang, "file_load_err")}
              </div>
            )}
            {phase === "ready" && data && data.leaderboard.length === 0 && (
              <div
                style={{
                  textAlign: "center",
                  color: "var(--muted)",
                  padding: "28px 12px",
                  fontSize: 13,
                }}
              >
                {t(lang, "prize_empty")}
              </div>
            )}
            {phase === "ready" &&
              data &&
              data.leaderboard.map((r) => {
                const isMe = r.userId === userId;
                const top3 = r.rank <= 3;
                return (
                  <div
                    key={r.userId}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 11,
                      padding: "11px 13px",
                      marginBottom: 8,
                      borderRadius: 13,
                      background: isMe ? "var(--surface-2)" : "var(--surface)",
                      border: isMe
                        ? "1.5px solid var(--accent, #8b5cf6)"
                        : "1px solid var(--border)",
                      boxShadow: "var(--shadow)",
                    }}
                  >
                    <span
                      style={{
                        flex: "none",
                        width: 28,
                        textAlign: "center",
                        fontSize: top3 ? 18 : 13,
                        fontWeight: 800,
                        color: "var(--muted)",
                      }}
                    >
                      {top3 ? MEDAL[r.rank - 1] : r.rank}
                    </span>
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 13.5,
                        fontWeight: isMe ? 800 : 600,
                        color: "var(--text)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {r.fullName}
                    </span>
                    <span style={{ flex: "none", display: "flex", alignItems: "center", gap: 8 }}>
                      {r.refCount > 0 && (
                        <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 700 }}>
                          👥{r.refCount}
                        </span>
                      )}
                      <b style={{ fontSize: 14, color: top3 ? "#f59e0b" : "var(--text)" }}>
                        {r.score}
                      </b>
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    </div>
  );
}

export { money };
