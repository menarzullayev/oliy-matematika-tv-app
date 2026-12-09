import { useEffect, useState } from "react";
import type { UserDto } from "@malakapro/shared";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import { getLiveLeaderboard } from "../api";
import type { LiveTestListItem, Leaderboard } from "../types";

/**
 * Live ro'yxati — .dc.html spec `vals_live_list` / `isLiveList` (1322-1358) 1:1.
 * Kunlik jadval kartalari: status pill (live=pulsing/mpPulse, soon=countdown, done=✓),
 * ishtirokchi/savol/vaqt/ball chiplari, done bo'lsa top-3 mini reyting, + Duel banner.
 * Live testni bosish → live-detail (yangi oraliq qadam, straight-join emas).
 *
 * Ma'lumot: server LiveTestListItem (status/ishtirokchi maydoni yo'q) — status
 * scheduledTime+timeLimitMinutes'дан hisoblanadi; done testlar uchun reyting lazy
 * yuklanadi (getLiveLeaderboard) → top-3 + ishtirokchi soni ko'rsatiladi.
 */

type LiveStatus = "soon" | "live" | "done";

const MEDALS = ["#f59e0b", "#94a3b8", "#d97706"];

/**
 * Status — REAL server `sessionStatus` bo'lsa shu ustuvor (active→live,
 * finished→done); sessiya hali yo'q (null) bo'lsa vaqtga asoslanib taxmin
 * qilinadi (soon/live/done) — faqat "hali sessiya ochilmagan" holat uchun.
 */
export function liveStatus(
  scheduledTime: string | null,
  timeLimitMinutes: number,
  nowMs: number,
  sessionStatus?: string | null,
): LiveStatus {
  if (sessionStatus === "active") return "live";
  if (sessionStatus === "finished") return "done";
  if (!scheduledTime) return "live";
  const start = new Date(scheduledTime).getTime();
  if (Number.isNaN(start)) return "live";
  const end = start + timeLimitMinutes * 60000;
  if (nowMs >= end) return "done";
  if (nowMs >= start) return "live";
  return "soon";
}

export function fmtCountdown(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const c = s % 60;
  const pad = (n: number) => (n < 10 ? "0" + n : "" + n);
  return h > 0 ? `${h}:${pad(m)}:${pad(c)}` : `${pad(m)}:${pad(c)}`;
}

export function fmtClock(scheduledTime: string | null): string {
  if (!scheduledTime) return "";
  const d = new Date(scheduledTime);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => (n < 10 ? "0" + n : "" + n);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function LiveList({
  lang,
  user,
  liveTests,
  onJoin,
  onDuel,
}: {
  lang: Lang;
  user: UserDto | null;
  liveTests: LiveTestListItem[];
  onJoin: (id: string) => void;
  onDuel: () => void | Promise<void>;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [boards, setBoards] = useState<Record<string, Leaderboard>>({});

  // Countdown/status jonli yangilanadi (soniyada).
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Yakunlangan testlar uchun reyting lazy yuklanadi (top-3; ishtirokchi soni real lt.participantCount'дан).
  useEffect(() => {
    let alive = true;
    const done = liveTests.filter(
      (lt) =>
        liveStatus(lt.scheduledTime, lt.timeLimitMinutes, Date.now(), lt.sessionStatus) ===
          "done" && !boards[lt.id],
    );
    done.forEach((lt) => {
      getLiveLeaderboard(lt.id)
        .then((b) => {
          if (alive) setBoards((prev) => ({ ...prev, [lt.id]: b }));
        })
        .catch(() => {});
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [liveTests]);

  const statusMeta: Record<LiveStatus, { label: string; color: string }> = {
    live: { label: t(lang, "live_now"), color: "var(--live)" },
    soon: { label: t(lang, "live_soon"), color: "var(--gold)" },
    done: { label: t(lang, "live_done"), color: "var(--faint)" },
  };

  const iconGrad: Record<LiveStatus, string> = {
    live: "linear-gradient(135deg,#ef4444,#f97316)",
    soon: "linear-gradient(135deg,#2AABEE,#3b82f6)",
    done: "linear-gradient(135deg,#f59e0b,#f97316)",
  };
  const ctaGrad: Record<LiveStatus, string> = {
    live: "linear-gradient(120deg,#ef4444,#f97316)",
    soon: "linear-gradient(120deg,#2AABEE,#3b82f6)",
    done: "linear-gradient(120deg,#f59e0b,#f97316)",
  };

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "6px 16px 88px" }}>
      {/* Duel banner (⚔️) */}
      <button
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          try {
            await onDuel();
          } finally {
            setBusy(false);
          }
        }}
        disabled={busy}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          width: "100%",
          textAlign: "left",
          border: "none",
          borderRadius: 16,
          padding: "14px 16px",
          marginBottom: 14,
          cursor: busy ? "default" : "pointer",
          background: "linear-gradient(120deg,#ec4899,#8b5cf6)",
          color: "#fff",
          boxShadow: "0 10px 24px rgba(139,92,246,.32)",
          opacity: busy ? 0.7 : 1,
          animation: "mpRise .35s ease both",
        }}
      >
        <span
          style={{
            width: 42,
            height: 42,
            flex: "none",
            borderRadius: 12,
            background: "rgba(255,255,255,.18)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <Icon name="duel" color="#fff" size={22} />
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 15, fontWeight: 800 }}>
            ⚔️ {t(lang, "duel_with_bot")}
          </span>
          <span style={{ display: "block", fontSize: 11.5, opacity: 0.9, marginTop: 2 }}>
            {user?.fullName ?? ""}
          </span>
        </span>
        <Icon name="chevRight" color="rgba(255,255,255,.85)" size={18} />
      </button>

      <div style={{ fontSize: 14, fontWeight: 800, margin: "6px 2px 10px" }}>
        {t(lang, "live_tests_title")}
      </div>

      {liveTests.length === 0 && (
        <p style={{ opacity: 0.6, textAlign: "center", padding: "24px 0" }}>
          {t(lang, "no_live_tests")}
        </p>
      )}

      {liveTests.map((lt) => {
        const st = liveStatus(lt.scheduledTime, lt.timeLimitMinutes, now, lt.sessionStatus);
        const meta = statusMeta[st];
        const board = boards[lt.id];
        const top3 = st === "done" && board ? board.leaderboard.slice(0, 3) : [];
        const participants = lt.participantCount; // REAL — LiveParticipant sonidan (server)
        const clock = fmtClock(lt.scheduledTime);
        const start = lt.scheduledTime ? new Date(lt.scheduledTime).getTime() : 0;
        const cta =
          st === "done"
            ? t(lang, "live_view_ranking")
            : st === "live"
              ? t(lang, "live_join_now")
              : t(lang, "live_detail_btn");

        const chip = (icon: string, tint: string, text: string) => (
          <span
            key={icon}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 11,
              fontWeight: 600,
              color: "var(--muted)",
              background: "var(--surface-2)",
              padding: "4px 9px",
              borderRadius: 999,
            }}
          >
            <Icon name={icon} color={tint} size={12} />
            {text}
          </span>
        );

        return (
          <button
            key={lt.id}
            onClick={() => onJoin(lt.id)}
            style={{
              width: "100%",
              textAlign: "left",
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 16,
              padding: 14,
              marginBottom: 12,
              cursor: "pointer",
              boxShadow: "var(--shadow)",
              color: "var(--text)",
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
                  background: iconGrad[st],
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon name="radio2" color="#fff" size={23} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 750, lineHeight: 1.25 }}>{lt.name}</div>
                <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
                  {clock ? `${t(lang, "live_schedule")} ${clock}` : t(lang, "live_now")}
                </div>
              </div>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  fontSize: 10,
                  fontWeight: 800,
                  padding: "3px 9px",
                  borderRadius: 999,
                  background: softColor(
                    st === "live" ? "#ef4444" : st === "soon" ? "#f59e0b" : "#94a3b8",
                    0.14,
                  ),
                  color: meta.color,
                  whiteSpace: "nowrap",
                  ...(st === "live" ? { animation: "mpPulse 1.6s infinite" } : null),
                }}
              >
                <span style={{ width: 6, height: 6, borderRadius: 999, background: meta.color }} />
                {st === "done" ? "✓ " : ""}
                {meta.label}
              </span>
            </div>

            {st !== "done" && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 11 }}>
                {chip("help", "#2AABEE", `${lt.questionCount} ${t(lang, "questions_count")}`)}
                {chip("clock", "#f59e0b", `${lt.timeLimitMinutes} ${t(lang, "live_min_short")}`)}
                {participants != null && chip("users", "#14b8a6", `${participants}`)}
                {chip("zap", "#8b5cf6", `${lt.basePoints} ${t(lang, "points_word")}`)}
              </div>
            )}

            {st === "soon" && start > now && (
              <div
                style={{
                  marginTop: 11,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 7,
                  background: "var(--surface-2)",
                  borderRadius: 12,
                  padding: "8px 12px",
                  fontSize: 13,
                  fontWeight: 800,
                  color: "var(--brand)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                <Icon name="clock" color="var(--brand)" size={14} />
                {t(lang, "live_starts_in")} {fmtCountdown(start - now)}
              </div>
            )}

            {top3.length > 0 && (
              <div
                style={{
                  marginTop: 11,
                  background: "var(--surface-2)",
                  borderRadius: 12,
                  padding: "11px 12px",
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    color: "var(--gold)",
                    marginBottom: 8,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Icon name="trophy" color="var(--gold)" size={14} />
                  {t(lang, "live_final_ranking")}
                </div>
                {top3.map((r, idx) => (
                  <div
                    key={r.userId}
                    style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}
                  >
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: MEDALS[idx],
                        flex: "none",
                      }}
                    />
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 12.5,
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {r.fullName ?? r.userId.slice(0, 6)}
                    </span>
                    <b style={{ fontSize: 12.5, color: MEDALS[idx] }}>{r.score}</b>
                  </div>
                ))}
              </div>
            )}

            <div
              style={{
                marginTop: 12,
                borderRadius: 13,
                background: ctaGrad[st],
                color: "#fff",
                fontWeight: 800,
                fontSize: 14,
                padding: 13,
                textAlign: "center",
                boxShadow: "0 6px 16px rgba(0,0,0,.14)",
              }}
            >
              {cta}
            </div>
          </button>
        );
      })}
    </div>
  );
}
