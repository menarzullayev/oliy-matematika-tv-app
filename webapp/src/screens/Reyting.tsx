import { useEffect, useState, type CSSProperties } from "react";
import type { UserDto } from "@malakapro/shared";
import { getLeaderboard } from "../api";
import type { UserLeaderboard, UserLeaderboardRow } from "../types";
import { t, type Lang } from "../i18n";
import { Icon } from "../icons";
import { fmt } from "../theme";
import { UserAvatar } from "../UserAvatar";

/**
 * Reyting — spec `vals_reyting` (1822-1877) 1:1: davr segmenti (hafta/umumiy),
 * medal podium (top-3), "sizning o'rningiz" gradient karta, to'liq ranjlangan ro'yxat.
 * `LeaderboardBoard` — Natijalar `rank` segmenti bilan bo'lishiladigan yagona komponent (DRY).
 * Server: getLeaderboard(period). Trend/region spec-demo edi — real ma'lumot yo'q, ko'rsatilmaydi.
 */

const AVATAR_COLORS = [
  "#8b5cf6",
  "#2AABEE",
  "#ef4444",
  "#22c55e",
  "#f59e0b",
  "#6366f1",
  "#14b8a6",
  "#ec4899",
];
const MEDAL_COL = ["#f5b301", "#9aa7b4", "#cd7f32"];
const MEDAL_GRAD = [
  "linear-gradient(180deg,#fde68a,#f0b429)",
  "linear-gradient(180deg,#eef2f6,#9aa7b4)",
  "linear-gradient(180deg,#f4d0a8,#cd7f32)",
];

function initialsOf(name?: string, fallback = "?"): string {
  const s = (name ?? "").trim();
  if (!s) return fallback;
  const parts = s.split(/\s+/).filter(Boolean);
  const ini = parts
    .slice(0, 2)
    .map((p) => p[0])
    .join("");
  return (ini || s[0]).toUpperCase();
}
function avColor(row: UserLeaderboardRow): string {
  let h = 0;
  const k = row.userId || "";
  for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) & 0x7fffffff;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function soft(hex: string, a: number): string {
  const h = hex.replace("#", "");
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}

const segOn: CSSProperties = {
  flex: 1,
  border: "none",
  borderRadius: 9,
  padding: 9,
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
  background: "var(--surface)",
  color: "var(--text)",
  boxShadow: "var(--shadow)",
};
const segOff: CSSProperties = {
  flex: 1,
  border: "none",
  borderRadius: 9,
  padding: 9,
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
  background: "transparent",
  color: "var(--muted)",
};

function PodiumCol({ row, rank }: { row: UserLeaderboardRow; rank: number }) {
  const first = rank === 1;
  const col = MEDAL_COL[rank - 1];
  const sz = first ? 70 : 56;
  const ped = first ? 66 : rank === 2 ? 50 : 38;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 6,
        flex: 1,
        minWidth: 0,
      }}
    >
      {first && (
        <div
          style={{
            lineHeight: 1,
            filter: "drop-shadow(0 2px 3px rgba(245,158,11,.4))",
            display: "flex",
            justifyContent: "center",
          }}
        >
          <Icon name="crown" color="var(--gold)" size={22} />
        </div>
      )}
      <UserAvatar
        userId={row.userId}
        size={sz}
        fallback={initialsOf(row.fullName)}
        style={{
          background: avColor(row),
          fontSize: first ? 21 : 17,
          border: `3px solid ${col}`,
          boxShadow: `0 6px 16px ${soft(col, 0.4)}`,
        }}
      />
      <div
        style={{
          fontSize: 12,
          fontWeight: 750,
          maxWidth: 96,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          textAlign: "center",
        }}
      >
        {(row.fullName ?? row.userId).split(/\s+/)[0]}
      </div>
      <div style={{ fontSize: 13.5, fontWeight: 850, color: col }}>{fmt(row.totalScore)}</div>
      <div
        style={{
          width: "100%",
          borderRadius: "12px 12px 0 0",
          background: MEDAL_GRAD[rank - 1],
          height: ped,
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "center",
          paddingTop: 9,
          boxShadow: "inset 0 2px 6px rgba(255,255,255,.5)",
        }}
      >
        <span
          style={{
            fontSize: 20,
            fontWeight: 900,
            color: "#fff",
            textShadow: "0 1px 2px rgba(0,0,0,.18)",
          }}
        >
          {rank}
        </span>
      </div>
    </div>
  );
}

/** Bo'lishiladigan reyting jadvali — davr segmenti + podium + siz + ro'yxat. */
export function LeaderboardBoard({ lang, user }: { lang: Lang; user: UserDto | null }) {
  const [period, setPeriod] = useState<"week" | "all">("all");
  const [board, setBoard] = useState<UserLeaderboard | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    void (async () => {
      try {
        const b = await getLeaderboard(period);
        if (live) setBoard(b);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [period]);

  const rows = board?.leaderboard ?? [];
  const empty = !loading && rows.length === 0;
  const top3 = rows.slice(0, 3);
  const podium = [1, 0, 2].filter((i) => top3[i] != null);
  const listRows = rows.slice(3);
  const me = user ? rows.find((r) => r.userId === user.id) : undefined;

  return (
    <div style={{ paddingBottom: 12, paddingTop: 8 }}>
      {/* participants + davr */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 11,
          padding: "0 2px",
        }}
      >
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>
          <b style={{ color: "var(--text)", fontSize: 15 }}>{fmt(rows.length)}</b>{" "}
          {t(lang, "participants")}
        </div>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            fontSize: 11,
            fontWeight: 700,
            color: "var(--gold)",
            background: "rgba(245,158,11,.12)",
            padding: "3px 10px",
            borderRadius: 999,
          }}
        >
          <Icon name="trophy" color="var(--gold)" size={13} />
          {t(lang, "leaderboard_word")}
        </span>
      </div>
      <div
        style={{
          display: "flex",
          gap: 6,
          background: "var(--surface-2)",
          borderRadius: 12,
          padding: 4,
          marginBottom: 6,
        }}
      >
        <button onClick={() => setPeriod("week")} style={period === "week" ? segOn : segOff}>
          {t(lang, "period_week")}
        </button>
        <button onClick={() => setPeriod("all")} style={period === "all" ? segOn : segOff}>
          {t(lang, "period_all")}
        </button>
      </div>

      {empty ? (
        <p style={{ opacity: 0.6, textAlign: "center", padding: "40px 0", color: "var(--muted)" }}>
          {t(lang, "leaderboard_empty")}
        </p>
      ) : (
        <>
          {/* PODIUM */}
          {top3.length > 0 && (
            <div style={{ display: "flex", alignItems: "flex-end", gap: 9, margin: "20px 6px 0" }}>
              {podium.map((i) => (
                <PodiumCol key={i} row={top3[i]} rank={i + 1} />
              ))}
            </div>
          )}

          {/* YOUR RANK */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              background: "linear-gradient(120deg,#2AABEE,#1f8fca)",
              borderRadius: 16,
              padding: "13px 15px",
              margin: "18px 0 16px",
              boxShadow: "0 10px 24px rgba(42,171,238,.32)",
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                minWidth: 38,
              }}
            >
              <div style={{ fontSize: 22, fontWeight: 900, color: "#fff", lineHeight: 1 }}>
                {me ? me.rank : "—"}
              </div>
              <div
                style={{
                  fontSize: 8.5,
                  letterSpacing: 0.5,
                  color: "rgba(255,255,255,.8)",
                  marginTop: 2,
                }}
              >
                {t(lang, "rank_word")}
              </div>
            </div>
            <UserAvatar
              userId={me?.userId ?? user?.id}
              size={42}
              fallback={initialsOf(me?.fullName ?? user?.fullName)}
              style={{
                background: "rgba(255,255,255,.2)",
                fontSize: 14,
                border: "2px solid rgba(255,255,255,.55)",
              }}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 10.5, color: "rgba(255,255,255,.85)", fontWeight: 700 }}>
                {t(lang, "your_place")}
              </div>
              <div
                style={{
                  fontSize: 14.5,
                  fontWeight: 800,
                  color: "#fff",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {me?.fullName ?? user?.fullName ?? "—"}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 17, fontWeight: 850, color: "#fff" }}>
                {fmt(me?.totalScore ?? 0)}
              </div>
              <div style={{ fontSize: 9, color: "rgba(255,255,255,.82)", letterSpacing: 0.6 }}>
                {t(lang, "col_ball")}
              </div>
            </div>
          </div>

          {/* FULL LIST */}
          {listRows.length > 0 && (
            <>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  color: "var(--muted)",
                  letterSpacing: 0.4,
                  margin: "0 2px 9px",
                }}
              >
                {t(lang, "full_list")}
              </div>
              {listRows.map((r) => {
                const you = user && r.userId === user.id;
                return (
                  <div
                    key={r.userId}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 11,
                      padding: "11px 12px",
                      borderRadius: 14,
                      marginBottom: 7,
                      background: you ? soft("#2AABEE", 0.1) : "var(--surface)",
                      border: you
                        ? `1.5px solid ${soft("#2AABEE", 0.5)}`
                        : "1px solid var(--border)",
                      boxShadow: "var(--shadow)",
                    }}
                  >
                    <span
                      style={{
                        width: 20,
                        textAlign: "center",
                        fontSize: 14,
                        fontWeight: 800,
                        color: "var(--muted)",
                      }}
                    >
                      {r.rank}
                    </span>
                    <UserAvatar
                      userId={r.userId}
                      size={38}
                      fallback={initialsOf(r.fullName)}
                      style={{ background: avColor(r), fontSize: 13 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 13.5,
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {r.fullName ?? r.userId.slice(0, 8)}
                      </div>
                    </div>
                    <b
                      style={{
                        fontSize: 14,
                        color: "var(--gold)",
                        minWidth: 44,
                        textAlign: "right",
                      }}
                    >
                      {fmt(r.totalScore)}
                    </b>
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Reyting ekrani (mustaqil) — Home "barchasi" yoki Natijalar'дан ochiladi. */
export function Reyting({
  lang,
  user,
  onGoPrize,
}: {
  lang: Lang;
  user: UserDto | null;
  onGoPrize: () => void;
}) {
  return (
    <div style={{ padding: "2px 16px 96px", maxWidth: 560, margin: "0 auto" }}>
      <button
        onClick={onGoPrize}
        style={{
          width: "100%",
          marginBottom: 12,
          border: "none",
          borderRadius: 14,
          background: "linear-gradient(120deg,#f59e0b,#ef4444)",
          color: "#fff",
          fontWeight: 800,
          fontSize: 14,
          padding: 14,
          cursor: "pointer",
          boxShadow: "0 8px 20px rgba(245,158,11,.3)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
        }}
      >
        🏆 {t(lang, "prize_cta")}
      </button>
      <LeaderboardBoard lang={lang} user={user} />
    </div>
  );
}
