import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { haptic } from "../telegram";
import { getDuelQueueStatus, joinDuelQueue, leaveDuelQueue, startDuel } from "../api";
import type { DuelStart } from "../types";

/**
 * Duel — raqib qidirish ekrani. Immersive full-screen.
 *
 * Oqim: real navbatga qo'shiladi (joinDuelQueue) → darhol yoki poll orqali
 * (~1.5s) haqiqiy raqib topilsa uning ismi bilan reveal → `onReady(start)`.
 * ~20s ichida hech kim topilmasa — halol BOT bilan davom etadi (mavjud
 * startDuel yo'li, o'zgarishsiz).
 *
 * INTEGRITY: raqib real bo'lsa server'dan kelgan HAQIQIY ismi ko'rsatiladi;
 * faqat bot-fallback holatida umumiy "bot" nomi ishlatiladi (soxta shaxs yo'q).
 */

export interface DuelOpponent {
  name: string;
  ini: string;
  av: string;
}

/** Halol umumiy raqib (bot) — soxta shaxs/shahar yo'q. */
export function botOpponent(lang: Lang): DuelOpponent {
  return { name: t(lang, "duel_bot_name"), ini: "🤖", av: "#8b5cf6" };
}

/** Real raqib (haqiqiy ism serverdan). */
export function realOpponent(name: string): DuelOpponent {
  return { name, ini: name.trim().charAt(0).toUpperCase() || "?", av: "#8b5cf6" };
}

/** `DuelStart`dan to'g'ri raqib (real ismi bilan yoki halol bot) — bir joyda, ikkala ekran ishlatadi. */
export function opponentFromDuel(
  start: { vsBot: boolean; opponentName?: string | null },
  lang: Lang,
): DuelOpponent {
  return !start.vsBot && start.opponentName ? realOpponent(start.opponentName) : botOpponent(lang);
}

const QUEUE_POLL_MS = 1500;
const QUEUE_TIMEOUT_MS = 20000;

const fill: CSSProperties = {
  position: "fixed",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  background: "var(--canvas)",
  color: "var(--text)",
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};

export function DuelSearch({
  lang,
  onReady,
  onCancel,
}: {
  lang: Lang;
  onReady: (start: DuelStart) => void;
  onCancel: () => void;
}) {
  const [matched, setMatched] = useState(false);
  const [foe, setFoe] = useState<DuelOpponent>(botOpponent(lang));
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let matchedTimer: ReturnType<typeof setTimeout> | null = null;
    const deadline = Date.now() + QUEUE_TIMEOUT_MS;

    const reveal = (start: DuelStart) => {
      if (cancelled) return;
      setFoe(opponentFromDuel(start, lang));
      setMatched(true);
      haptic("success");
      matchedTimer = setTimeout(() => {
        if (!cancelled) onReadyRef.current(start);
      }, 1100);
    };

    const fallbackToBot = async () => {
      void leaveDuelQueue();
      try {
        const start = await startDuel(lang);
        reveal(start);
      } catch {
        if (!cancelled) onCancel();
      }
    };

    const poll = () => {
      pollTimer = setTimeout(async () => {
        if (cancelled) return;
        try {
          const res = await getDuelQueueStatus(lang);
          if (res.matched) {
            reveal(res.duel);
            return;
          }
        } catch {
          // tarmoq xatosi — keyingi urinishda davom etamiz
        }
        if (Date.now() >= deadline) {
          await fallbackToBot();
        } else {
          poll();
        }
      }, QUEUE_POLL_MS);
    };

    (async () => {
      try {
        const res = await joinDuelQueue(lang);
        if (res.matched) {
          reveal(res.duel);
        } else {
          poll();
        }
      } catch {
        await fallbackToBot();
      }
    })();

    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
      if (matchedTimer) clearTimeout(matchedTimer);
      void leaveDuelQueue();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, []);

  return (
    <div style={fill}>
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div
          style={{
            maxWidth: 640,
            margin: "0 auto",
            padding: "58px 16px 40px",
            textAlign: "center",
          }}
        >
          {!matched ? (
            <>
              {/* Qidiruv pulsatsiyasi */}
              <div style={{ position: "relative", width: 132, height: 132, margin: "0 auto" }}>
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    borderRadius: "50%",
                    background: "linear-gradient(135deg,#ec4899,#8b5cf6)",
                    opacity: 0.16,
                    animation: "mpPulse 1.6s infinite",
                  }}
                />
                <div
                  style={{
                    position: "absolute",
                    inset: 18,
                    borderRadius: "50%",
                    background: "linear-gradient(135deg,#ec4899,#8b5cf6)",
                    display: "grid",
                    placeItems: "center",
                    boxShadow: "0 14px 30px rgba(139,92,246,.42)",
                  }}
                >
                  <Icon name="duel" color="#fff" size={40} />
                </div>
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, marginTop: 26 }}>
                {t(lang, "duel_searching")}
              </div>
              <div style={{ fontSize: 13.5, color: "var(--muted)", marginTop: 6 }}>
                {t(lang, "duel_search_sub")}
              </div>
            </>
          ) : (
            <>
              {/* Raqib topildi */}
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 800,
                  color: "#8b5cf6",
                  letterSpacing: 0.4,
                  animation: "mpPop .4s ease both",
                }}
              >
                ✨ {t(lang, "duel_matched")}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 18,
                  marginTop: 22,
                }}
              >
                <div style={{ textAlign: "center", animation: "mpRise .4s ease both" }}>
                  <div
                    style={{
                      width: 66,
                      height: 66,
                      borderRadius: "50%",
                      background: "#2AABEE",
                      color: "#fff",
                      display: "grid",
                      placeItems: "center",
                      fontSize: 19,
                      fontWeight: 800,
                      margin: "0 auto",
                      boxShadow: "0 8px 18px rgba(42,171,238,.4)",
                    }}
                  >
                    {t(lang, "duel_siz")}
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginTop: 8 }}>
                    {t(lang, "duel_siz")}
                  </div>
                </div>
                <div style={{ fontSize: 21, fontWeight: 850, color: "var(--muted)" }}>
                  {t(lang, "duel_vs")}
                </div>
                <div style={{ textAlign: "center", animation: "mpRise .55s ease both" }}>
                  <div
                    style={{
                      width: 66,
                      height: 66,
                      borderRadius: "50%",
                      background: foe.av,
                      color: "#fff",
                      display: "grid",
                      placeItems: "center",
                      fontSize: 19,
                      fontWeight: 800,
                      margin: "0 auto",
                      boxShadow: "0 8px 18px rgba(0,0,0,.2)",
                    }}
                  >
                    {foe.ini}
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginTop: 8 }}>{foe.name}</div>
                </div>
              </div>
            </>
          )}

          <button
            onClick={onCancel}
            style={{
              marginTop: 30,
              border: "1px solid var(--border)",
              borderRadius: 999,
              background: "var(--surface)",
              color: "var(--muted)",
              fontWeight: 700,
              fontSize: 13.5,
              padding: "10px 28px",
              cursor: "pointer",
            }}
          >
            {t(lang, "duel_cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
