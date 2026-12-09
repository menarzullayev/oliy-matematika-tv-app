import { useEffect, useState, type CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { getLiveLeaderboard } from "../api";
import type { LiveTestDetail, Leaderboard } from "../types";
import { liveStatus, fmtCountdown, fmtClock } from "./LiveList";

/**
 * Live detali — .dc.html spec `vals_live_detail` / `isLiveDetail` (1362-1436) 1:1.
 * Holatga-moslashuvchi (state-adaptive): soon → hero + countdown + join,
 * live → "hozir qatnashish" CTA, done → yakuniy reyting.
 * Immersive ekran (Shell yo'q) — hero to'liq enga cho'ziladi, o'z back tugmasi bilan.
 * Join → App joinLiveTest → live-play.
 */

const MEDALS = ["#f59e0b", "#94a3b8", "#d97706"];
const fill: CSSProperties = {
  position: "fixed",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  background: "var(--canvas)",
  color: "var(--text)",
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};

export function LiveDetail({
  lang,
  test,
  onJoin,
  onBack,
}: {
  lang: Lang;
  test: LiveTestDetail;
  onJoin: () => void | Promise<void>;
  onBack: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [board, setBoard] = useState<Leaderboard | null>(null);

  const st = liveStatus(test.scheduledTime, test.timeLimitMinutes, now, test.sessionStatus);
  const isDone = st === "done";
  const isLive = st === "live";
  const isSoon = st === "soon";
  const clock = fmtClock(test.scheduledTime);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isDone) return;
    let alive = true;
    getLiveLeaderboard(test.id)
      .then((b) => {
        if (alive) setBoard(b);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isDone, test.id]);

  const start = test.scheduledTime ? new Date(test.scheduledTime).getTime() : 0;
  const end = start + test.timeLimitMinutes * 60000;
  const heroGrad = isDone
    ? "linear-gradient(135deg,#3b82f6,#6366f1)"
    : isLive
      ? "linear-gradient(135deg,#ef4444,#f97316)"
      : "linear-gradient(135deg,#2AABEE,#3b82f6)";

  async function doJoin() {
    if (busy) return;
    setBusy(true);
    try {
      await onJoin();
    } finally {
      setBusy(false);
    }
  }

  const rules: { badge: string; bg: string; color: string; text: string }[] = [
    {
      badge: "+",
      bg: "var(--correct-bg)",
      color: "var(--green-d)",
      text: t(lang, "live_rule_correct"),
    },
    { badge: "−", bg: "var(--wrong-bg)", color: "var(--live)", text: t(lang, "live_rule_wrong") },
    { badge: "0", bg: "var(--surface-2)", color: "var(--muted)", text: t(lang, "live_rule_skip") },
  ];

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", paddingBottom: 100 }}>
          {/* Hero (enga cho'ziladi) */}
          <div
            style={{
              position: "relative",
              padding: "30px 20px 26px",
              background: heroGrad,
              textAlign: "center",
              color: "#fff",
            }}
          >
            <button
              onClick={onBack}
              aria-label={t(lang, "back")}
              style={{
                position: "absolute",
                top: 14,
                left: 14,
                width: 36,
                height: 36,
                borderRadius: 999,
                border: "none",
                background: "rgba(255,255,255,.2)",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
              }}
            >
              <Icon name="chevLeft" color="#fff" size={20} />
            </button>
            <div
              style={{
                width: 72,
                height: 72,
                margin: "0 auto",
                borderRadius: "50%",
                background: "rgba(255,255,255,.18)",
                display: "grid",
                placeItems: "center",
              }}
            >
              <Icon name="radio2" color="#fff" size={34} />
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 14, lineHeight: 1.25 }}>
              {test.name}
            </div>
            {test.isPremium && (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  marginTop: 8,
                  fontSize: 11,
                  fontWeight: 800,
                  padding: "3px 12px",
                  borderRadius: 999,
                  background: "rgba(255,255,255,.2)",
                }}
              >
                <Icon name="crown" color="#fff" size={12} />
                {t(lang, "premium")}
              </span>
            )}
            <div style={{ fontSize: 12.5, opacity: 0.92, marginTop: 8 }}>
              {clock ? `${t(lang, "live_schedule")} ${clock}` : t(lang, "live_now")}
            </div>
          </div>

          <div style={{ padding: "0 16px" }}>
            {/* Countdown (soon/live) */}
            {!isDone && (
              <div
                style={{
                  marginTop: 18,
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: 16,
                  padding: 16,
                  textAlign: "center",
                  boxShadow: "var(--shadow)",
                }}
              >
                <div
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    color: "var(--muted)",
                    letterSpacing: 0.6,
                    textTransform: "uppercase",
                  }}
                >
                  ⏳ {isLive ? t(lang, "live_ends_in") : t(lang, "live_starts_in")}
                </div>
                <div
                  style={{
                    fontSize: 38,
                    fontWeight: 850,
                    color: "var(--brand)",
                    letterSpacing: 1,
                    marginTop: 4,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {fmtCountdown((isLive ? end : start) - now)}
                </div>
              </div>
            )}

            {/* Join CTA (soon/live) */}
            {!isDone && (
              <button
                onClick={doJoin}
                disabled={busy}
                style={{
                  width: "100%",
                  border: isLive || isSoon ? "none" : undefined,
                  borderRadius: 14,
                  fontWeight: 800,
                  fontSize: 15,
                  padding: 15,
                  marginTop: 12,
                  cursor: busy ? "default" : "pointer",
                  color: "#fff",
                  opacity: busy ? 0.7 : 1,
                  background: isLive
                    ? "linear-gradient(120deg,#ef4444,#f97316)"
                    : "linear-gradient(120deg,#2AABEE,#3b82f6)",
                  boxShadow: isLive
                    ? "0 8px 20px rgba(239,68,68,.3)"
                    : "0 8px 20px rgba(42,171,238,.3)",
                }}
              >
                {isLive ? `▶ ${t(lang, "live_join_now")}` : t(lang, "live_join_now")}
              </button>
            )}

            {/* Done: yakuniy holat + reyting */}
            {isDone && (
              <>
                <div
                  style={{
                    marginTop: 18,
                    background: "var(--surface-2)",
                    color: "var(--faint)",
                    borderRadius: 14,
                    padding: 15,
                    textAlign: "center",
                    fontWeight: 800,
                    fontSize: 15,
                  }}
                >
                  {t(lang, "live_test_ended")}
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 10,
                    marginTop: 14,
                  }}
                >
                  <Stat
                    value={`${test.timeLimitMinutes} ${t(lang, "live_min_short")}`}
                    label={t(lang, "live_time_word")}
                  />
                  <Stat
                    value={board ? `${board.leaderboard.length}` : "—"}
                    label={t(lang, "h_participants")}
                  />
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    margin: "20px 2px 10px",
                  }}
                >
                  <span
                    style={{
                      fontSize: 14,
                      fontWeight: 800,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <Icon name="trophy" color="var(--gold)" size={16} />
                    {t(lang, "live_board")}
                  </span>
                  {board && (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: "var(--brand)",
                        background: "var(--surface-2)",
                        padding: "3px 10px",
                        borderRadius: 999,
                      }}
                    >
                      {board.leaderboard.length} {t(lang, "live_people")}
                    </span>
                  )}
                </div>
                {(!board || board.leaderboard.length === 0) && (
                  <p style={{ opacity: 0.6, fontSize: 13, textAlign: "center", padding: "12px 0" }}>
                    {t(lang, "leaderboard_empty")}
                  </p>
                )}
                {board?.leaderboard.map((r, idx) => (
                  <div
                    key={r.userId}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 11,
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                      borderRadius: 13,
                      padding: "10px 12px",
                      marginBottom: 7,
                      boxShadow: "var(--shadow)",
                    }}
                  >
                    <span
                      style={{
                        width: 22,
                        textAlign: "center",
                        fontSize: 13,
                        fontWeight: 800,
                        color: MEDALS[idx] ?? "var(--faint)",
                      }}
                    >
                      {r.rank}
                    </span>
                    <Avatar name={r.fullName ?? r.userId} />
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 13,
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {r.fullName ?? r.userId.slice(0, 6)}
                    </span>
                    <b style={{ fontSize: 14, color: "var(--gold)" }}>{r.score}</b>
                  </div>
                ))}
              </>
            )}

            {/* Ball qoidalari (soon/live) */}
            {!isDone && (
              <div
                style={{
                  marginTop: 20,
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: 16,
                  padding: 15,
                  boxShadow: "var(--shadow)",
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 800, marginBottom: 12 }}>
                  ℹ️ {t(lang, "live_rules_title")}
                </div>
                {rules.map((r) => (
                  <div key={r.badge} style={{ display: "flex", gap: 10, marginBottom: 11 }}>
                    <span
                      style={{
                        width: 22,
                        height: 22,
                        flex: "none",
                        borderRadius: 999,
                        background: r.bg,
                        color: r.color,
                        display: "grid",
                        placeItems: "center",
                        fontWeight: 800,
                        fontSize: 13,
                      }}
                    >
                      {r.badge}
                    </span>
                    <div style={{ fontSize: 12.5, lineHeight: 1.45, color: "var(--muted)" }}>
                      {r.text}
                    </div>
                  </div>
                ))}
                <div
                  style={{
                    display: "flex",
                    gap: 10,
                    alignItems: "center",
                    paddingTop: 11,
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <Icon name="award" color="var(--gold)" size={16} />
                  <div style={{ fontSize: 12.5, lineHeight: 1.4, fontWeight: 700 }}>
                    {t(lang, "live_premium_reward")}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 14,
        padding: 14,
        textAlign: "center",
        boxShadow: "var(--shadow)",
      }}
    >
      <div style={{ fontSize: 20, fontWeight: 800 }}>{value}</div>
      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>{label}</div>
    </div>
  );
}

function Avatar({ name }: { name: string }) {
  const ini = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <div
      style={{
        width: 32,
        height: 32,
        flex: "none",
        borderRadius: "50%",
        background: "#2AABEE",
        display: "grid",
        placeItems: "center",
        color: "#fff",
        fontSize: 11,
        fontWeight: 800,
      }}
    >
      {ini}
    </div>
  );
}
