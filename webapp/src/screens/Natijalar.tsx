import { useEffect, useState } from "react";
import type { UserDto } from "@malakapro/shared";
import { isPracticeKind } from "@malakapro/shared";
import {
  getUserStats,
  getMyAttempts,
  getMySimulatorAttempts,
  getMyGroup,
  getGroupLeaderboard,
  createGroup,
  joinGroup,
  leaveGroup,
} from "../api";
import type {
  ProfileStats,
  AttemptHistoryItem,
  SimulatorAttemptHistoryItem,
  MyGroup,
  GroupLeaderboardRow,
} from "../types";
import { t, bcp47, type Lang } from "../i18n";
import { LeaderboardBoard } from "./Reyting";
import { StatsCard } from "./Profile";

/**
 * Natijalar — sub-segment tabs (rank / statistics).
 * `rank` → bo'lishiladigan reyting jadvali (LeaderboardBoard, getLeaderboard).
 * `statistics` → foydalanuvchi yig'ma statistikasi (getUserStats) + REAL urinishlar
 * tarixi (getMyAttempts + getMySimulatorAttempts, backend GET /attempts & /simulator-attempts).
 */

const subOn = {
  flex: 1,
  border: "none",
  borderRadius: 10,
  padding: 9,
  fontSize: 13,
  fontWeight: 800,
  cursor: "pointer",
  background: "var(--brand)",
  color: "#fff",
} as const;
const subOff = {
  flex: 1,
  border: "none",
  borderRadius: 10,
  padding: 9,
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
  background: "transparent",
  color: "var(--muted)",
} as const;

interface AttemptRow {
  id: string;
  title: string;
  right: string;
  when: string;
  /** [T28] faqat yakunlangan TEST urinishlari tahlilga ochiladi */
  reviewable: boolean;
}

function fmtWhen(iso: string, lang: Lang): string {
  try {
    return new Date(iso).toLocaleDateString(bcp47(lang), {
      day: "numeric",
      month: "short",
    });
  } catch {
    return "";
  }
}

function AttemptsCard({
  lang,
  rows,
  onOpenReview,
}: {
  readonly lang: Lang;
  readonly rows: AttemptRow[];
  readonly onOpenReview: (attemptId: string) => void;
}) {
  // [T28] Butun tarix + bosqichma-bosqich ko'rsatish (8 → +12)
  const [visible, setVisible] = useState(8);
  const shown = rows.slice(0, visible);
  return (
    <div
      style={{
        marginTop: 12,
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 16,
        padding: 15,
        boxShadow: "var(--shadow)",
      }}
    >
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 800,
          letterSpacing: 0.6,
          color: "var(--muted)",
          marginBottom: 12,
        }}
      >
        {t(lang, "attempts_recent_title")}
      </div>
      {rows.length === 0 ? (
        <div
          style={{ textAlign: "center", padding: "18px 0", color: "var(--faint)", fontSize: 12.5 }}
        >
          {t(lang, "attempts_empty")}
        </div>
      ) : (
        shown.map((r, i) => {
          const inner = (
            <>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 650,
                    color: "var(--text)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    textAlign: "left",
                  }}
                >
                  {r.title}
                </div>
                <div
                  style={{ fontSize: 10.5, color: "var(--faint)", marginTop: 1, textAlign: "left" }}
                >
                  {r.when}
                </div>
              </div>
              <span style={{ flex: "none", fontSize: 13, fontWeight: 800, color: "var(--brand)" }}>
                {r.right}
              </span>
              {r.reviewable && (
                <span style={{ flex: "none", color: "var(--faint)", fontSize: 14 }}>›</span>
              )}
            </>
          );
          const rowStyle = {
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "9px 0",
            width: "100%",
            borderBottom: i === shown.length - 1 ? "none" : "1px solid var(--border-2)",
          } as const;
          // [T28] Yakunlangan test urinishi → to'liq tahlil
          return r.reviewable ? (
            <button
              key={r.id}
              onClick={() => onOpenReview(r.id)}
              style={{
                ...rowStyle,
                border: "none",
                borderBottom: rowStyle.borderBottom,
                background: "transparent",
                cursor: "pointer",
              }}
            >
              {inner}
            </button>
          ) : (
            <div key={r.id} style={rowStyle}>
              {inner}
            </div>
          );
        })
      )}
      {rows.length > visible && (
        <button
          onClick={() => setVisible((v) => v + 12)}
          style={{
            width: "100%",
            marginTop: 10,
            border: "1px solid var(--border)",
            borderRadius: 11,
            background: "var(--surface-2)",
            color: "var(--text)",
            fontWeight: 700,
            fontSize: 12.5,
            padding: 10,
            cursor: "pointer",
          }}
        >
          {t(lang, "show_more")} ({rows.length - visible})
        </button>
      )}
    </div>
  );
}

export function Natijalar({
  lang,
  user,
  onOpenReview,
}: {
  readonly lang: Lang;
  readonly user: UserDto | null;
  /** [T28] yakunlangan urinish → to'liq tahlil */
  readonly onOpenReview: (attemptId: string) => void;
}) {
  const [sub, setSub] = useState<"rank" | "team" | "stats">("rank");
  const [stats, setStats] = useState<ProfileStats | null>(null);
  const [attempts, setAttempts] = useState<AttemptRow[] | null>(null);

  useEffect(() => {
    if (sub !== "stats") return;
    if (!stats) void (async () => setStats(await getUserStats()))();
    if (attempts === null) {
      void (async () => {
        try {
          const [ta, sa] = await Promise.all([
            getMyAttempts().catch(() => [] as AttemptHistoryItem[]),
            getMySimulatorAttempts(lang).catch(() => [] as SimulatorAttemptHistoryItem[]),
          ]);
          const merged: (AttemptRow & { ts: number })[] = [
            ...ta.map((a) => ({
              id: a.attemptId,
              title: isPracticeKind(a.kind)
                ? `${a.testTitle || t(lang, a.kind === "review" ? "rev_run_title" : "mist_run_title")} · ${t(lang, "prac_mode")}`
                : a.testTitle || t(lang, "admin_s_tests"),
              right: `${Math.round(a.percentage)}%`,
              when: fmtWhen(a.finishedAt || a.startedAt, lang),
              ts: new Date(a.finishedAt || a.startedAt).getTime() || 0,
              reviewable: a.status === "completed", // [T28]
            })),
            ...sa.map((a) => ({
              id: a.attemptId,
              title: a.simulatorName,
              right: `${a.score}`,
              when: fmtWhen(a.finishedAt || a.startedAt, lang),
              ts: new Date(a.finishedAt || a.startedAt).getTime() || 0,
              reviewable: false,
            })),
          ];
          merged.sort((x, y) => y.ts - x.ts);
          // [T28] 8-limit YO'Q — to'liq tarix (ko'rsatish bosqichma-bosqich)
          setAttempts(merged.map(({ ts: _ts, ...r }) => r));
        } catch {
          setAttempts([]);
        }
      })();
    }
  }, [sub, stats, attempts, lang]);

  return (
    <div style={{ padding: "2px 16px 96px", maxWidth: 560, margin: "0 auto" }}>
      <div
        style={{
          display: "flex",
          gap: 6,
          background: "var(--surface-2)",
          borderRadius: 13,
          padding: 5,
          marginTop: 8,
          marginBottom: 4,
        }}
      >
        <button onClick={() => setSub("rank")} style={sub === "rank" ? subOn : subOff}>
          {t(lang, "sub_rank")}
        </button>
        <button onClick={() => setSub("team")} style={sub === "team" ? subOn : subOff}>
          {t(lang, "sub_team")}
        </button>
        <button onClick={() => setSub("stats")} style={sub === "stats" ? subOn : subOff}>
          {t(lang, "sub_stats")}
        </button>
      </div>

      {sub === "rank" ? (
        <LeaderboardBoard lang={lang} user={user} />
      ) : sub === "team" ? (
        <TeamPanel lang={lang} />
      ) : (
        <div style={{ paddingTop: 12 }}>
          {stats ? (
            <>
              <StatsCard lang={lang} stats={stats} />
              {attempts !== null && (
                <AttemptsCard lang={lang} rows={attempts} onOpenReview={onOpenReview} />
              )}
            </>
          ) : (
            <p
              style={{
                opacity: 0.6,
                textAlign: "center",
                padding: "40px 0",
                color: "var(--muted)",
              }}
            >
              {t(lang, "loading")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** [№22/25] Jamoa paneli — kod bilan qo'shilish/yaratish, a'zolar reytingi, jamoalar top. */
function TeamPanel({ lang }: { readonly lang: Lang }) {
  const [mine, setMine] = useState<MyGroup | null>(null);
  const [board, setBoard] = useState<GroupLeaderboardRow[]>([]);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [g, b] = await Promise.all([
        getMyGroup().catch(() => null),
        getGroupLeaderboard().catch(() => ({ groups: [] as GroupLeaderboardRow[] })),
      ]);
      if (!alive) return;
      setMine(g);
      setBoard(b.groups);
    })();
    return () => {
      alive = false;
    };
  }, [tick]);

  const cardBase = {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: 16,
    padding: 15,
    boxShadow: "var(--shadow)",
    marginTop: 12,
  } as const;
  const inputStyle = {
    width: "100%",
    border: "1px solid var(--border)",
    borderRadius: 11,
    padding: "11px 12px",
    fontSize: 13,
    background: "var(--surface-2)",
    color: "var(--text)",
    outline: "none",
    fontFamily: "inherit",
  } as const;

  if (mine === null)
    return (
      <p style={{ opacity: 0.6, textAlign: "center", padding: "40px 0", color: "var(--muted)" }}>
        {t(lang, "loading")}
      </p>
    );

  return (
    <div style={{ paddingTop: 12 }}>
      {!mine.group ? (
        <>
          <div style={cardBase}>
            <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 4 }}>
              {t(lang, "team_join_title")}
            </div>
            <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 10 }}>
              {t(lang, "team_join_sub")}
            </div>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="ABC123"
              maxLength={8}
              style={inputStyle}
            />
            <button
              onClick={async () => {
                if (busy || code.trim().length < 4) return;
                setBusy(true);
                try {
                  await joinGroup(code.trim());
                  setTick((k) => k + 1);
                } catch {
                  /* xato toast api.ts */
                } finally {
                  setBusy(false);
                }
              }}
              disabled={busy}
              style={{
                width: "100%",
                marginTop: 10,
                border: "none",
                borderRadius: 12,
                background: "var(--brand)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 13.5,
                padding: 12,
                cursor: "pointer",
              }}
            >
              {t(lang, "team_join_btn")}
            </button>
          </div>
          <div style={cardBase}>
            <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 10 }}>
              {t(lang, "team_create_title")}
            </div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t(lang, "team_name_ph")}
              style={inputStyle}
            />
            <button
              onClick={async () => {
                if (busy || name.trim().length < 2) return;
                setBusy(true);
                try {
                  await createGroup(name.trim());
                  setTick((k) => k + 1);
                } catch {
                  /* xato toast */
                } finally {
                  setBusy(false);
                }
              }}
              disabled={busy}
              style={{
                width: "100%",
                marginTop: 10,
                border: "1.5px solid var(--brand)",
                borderRadius: 12,
                background: "var(--surface)",
                color: "var(--brand)",
                fontWeight: 800,
                fontSize: 13.5,
                padding: 12,
                cursor: "pointer",
              }}
            >
              {t(lang, "team_create_btn")}
            </button>
          </div>
        </>
      ) : (
        <div style={cardBase}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 850 }}>{mine.group.name}</div>
              <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
                {t(lang, "team_members", { n: String(mine.group.memberCount) })} ·{" "}
                {mine.group.totalScore} {t(lang, "ball_word")}
                {mine.group.division ? ` · ${t(lang, `div_${mine.group.division}`)}` : ""}
              </div>
            </div>
            {mine.group.code && (
              <span
                style={{
                  flex: "none",
                  fontSize: 12,
                  fontWeight: 900,
                  letterSpacing: 1,
                  background: "var(--surface-2)",
                  borderRadius: 9,
                  padding: "7px 10px",
                  color: "var(--brand)",
                }}
              >
                {mine.group.code}
              </span>
            )}
          </div>
          <div style={{ marginTop: 14 }}>
            {(mine.members ?? []).map((m) => (
              <div
                key={m.userId}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "8px 0",
                  borderBottom: "1px solid var(--border-2)",
                }}
              >
                <span
                  style={{
                    flex: "none",
                    width: 22,
                    fontSize: 12,
                    fontWeight: 800,
                    color: "var(--muted)",
                  }}
                >
                  {m.rank}
                </span>
                <span
                  style={{
                    flex: 1,
                    fontSize: 13,
                    fontWeight: 650,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {m.fullName}
                </span>
                <span
                  style={{ flex: "none", fontSize: 13, fontWeight: 800, color: "var(--brand)" }}
                >
                  {m.score}
                </span>
              </div>
            ))}
          </div>
          {!mine.group.isOwner && (
            <button
              onClick={async () => {
                if (busy || !mine.group) return;
                setBusy(true);
                try {
                  await leaveGroup(mine.group.id);
                  setTick((k) => k + 1);
                } catch {
                  /* xato toast */
                } finally {
                  setBusy(false);
                }
              }}
              style={{
                width: "100%",
                marginTop: 12,
                border: "1px solid var(--border)",
                borderRadius: 11,
                background: "var(--surface-2)",
                color: "var(--muted)",
                fontWeight: 700,
                fontSize: 12.5,
                padding: 10,
                cursor: "pointer",
              }}
            >
              {t(lang, "team_leave")}
            </button>
          )}
        </div>
      )}

      {board.length > 0 && (
        <div style={cardBase}>
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 800,
              letterSpacing: 0.6,
              color: "var(--muted)",
              marginBottom: 10,
            }}
          >
            {t(lang, "team_board")}
          </div>
          {board.map((g) => (
            <div
              key={g.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "8px 0",
                borderBottom: "1px solid var(--border-2)",
              }}
            >
              <span
                style={{
                  flex: "none",
                  width: 22,
                  fontSize: 12,
                  fontWeight: 800,
                  color: "var(--muted)",
                }}
              >
                {g.rank}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 650,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {g.name}
                </div>
                <div style={{ fontSize: 10.5, color: "var(--faint)" }}>
                  {t(lang, "team_members", { n: String(g.memberCount) })}
                </div>
              </div>
              <span style={{ flex: "none", fontSize: 13, fontWeight: 800, color: "var(--brand)" }}>
                {g.totalScore}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
