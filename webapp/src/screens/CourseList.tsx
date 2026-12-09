import type { CSSProperties } from "react";
import type { UserDto } from "@malakapro/shared";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import type { CourseListItem } from "../types";

/**
 * Kurslar (interaktiv darsliklar) ro'yxati — .dc.html spec `vals_course_list` /
 * `isCourseList` (862-877) 1:1. Rangli chap-aksent modul kartasi: kvadrat rang
 * ikonka (graduation-cap), sarlavha + tavsif, "N/M dars" soft-rang pill (book),
 * ingichka progress chizig'i + lock badge, chevRight.
 *
 * Shell-o'ralgan (immersive emas) — sarlavha/ortga/pastki-nav App chrome'дан
 * keladi (SimList bilan bir xil naqsh). Premium-gating: admin||isPremium yoki
 * isDemo/free bepul; server 403'ни api interceptor ushlaydi.
 */

function isAdmin(user: UserDto | null): boolean {
  return user?.role === "admin" || user?.role === "superadmin";
}

/** Spec modul ranglari (amber/red/purple/blue) — real kursда rang yo'q, id'дан barqaror tanlanadi. */
const ACCENTS = ["#f59e0b", "#ef4444", "#8b5cf6", "#2AABEE", "#22c55e", "#14b8a6"];
export function courseAccent(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return ACCENTS[h % ACCENTS.length];
}

export function CourseList({
  lang,
  user,
  courses,
  onOpen,
}: {
  lang: Lang;
  user: UserDto | null;
  courses: CourseListItem[];
  onOpen: (id: string) => void;
}) {
  const hasPremium = isAdmin(user) || user?.isPremium === true;

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "6px 16px 88px" }}>
      <p style={{ fontSize: 13, color: "var(--muted)", margin: "8px 2px 14px", fontWeight: 600 }}>
        📚 {user?.fullName ?? t(lang, "courses_title")}
      </p>

      {courses.length === 0 && (
        <p style={{ opacity: 0.6, textAlign: "center", padding: "24px 0" }}>
          {t(lang, "no_courses")}
        </p>
      )}

      {courses.map((c) => {
        const accent = courseAccent(c.id);
        const soft = softColor(accent, 0.14);
        const locked = c.tier !== "free" && !c.isDemo && !hasPremium;
        const pct = Math.max(0, Math.min(100, c.percentage));

        return (
          <button
            key={c.id}
            onClick={() => onOpen(c.id)}
            style={{
              width: "100%",
              textAlign: "left",
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderLeft: `4px solid ${accent}`,
              borderRadius: 16,
              padding: 15,
              marginBottom: 11,
              display: "flex",
              alignItems: "center",
              gap: 13,
              cursor: "pointer",
              boxShadow: "var(--shadow)",
              animation: "mpRise .35s ease both",
            }}
          >
            <div
              style={{
                width: 46,
                height: 46,
                flex: "none",
                borderRadius: 13,
                background: locked ? softColor(accent, 0.18) : accent,
                display: "grid",
                placeItems: "center",
              }}
            >
              <Icon name={locked ? "lock" : "courses"} color={locked ? accent : "#fff"} size={24} />
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 15, fontWeight: 750, color: "var(--text)" }}>
                  {c.title}
                </span>
                {locked && <span style={{ flex: "none" }}>🔒</span>}
              </div>
              {c.description && (
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2, lineHeight: 1.4 }}>
                  {c.description}
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  marginTop: 9,
                  flexWrap: "wrap",
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    fontSize: 11,
                    fontWeight: 800,
                    padding: "3px 10px",
                    borderRadius: 999,
                    background: soft,
                    color: accent,
                  }}
                >
                  <Icon name="bookOpen" color={accent} size={12} />
                  {c.completedCount}/{c.lessonsCount} {t(lang, "lessons_word")}
                </span>
                {locked ? (
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 800,
                      padding: "2px 9px",
                      borderRadius: 999,
                      textTransform: "uppercase",
                      background: softColor("#8b5cf6", 0.14),
                      color: "#8b5cf6",
                    }}
                  >
                    💎 {t(lang, "premium")}
                  </span>
                ) : (
                  c.isDemo && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        padding: "2px 9px",
                        borderRadius: 999,
                        textTransform: "uppercase",
                        background: softColor("#22c55e", 0.14),
                        color: "#22c55e",
                      }}
                    >
                      {t(lang, "demo")}
                    </span>
                  )
                )}
              </div>

              {pct > 0 && (
                <div
                  style={{
                    height: 5,
                    borderRadius: 999,
                    background: "var(--surface-2)",
                    overflow: "hidden",
                    marginTop: 9,
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${pct}%`,
                      borderRadius: 999,
                      background: accent,
                      transition: "width .4s ease",
                    }}
                  />
                </div>
              )}
            </div>

            <Icon
              name="chevRight"
              color="var(--faint)"
              size={18}
              style={{ flex: "none", alignSelf: "center" } as CSSProperties}
            />
          </button>
        );
      })}
    </div>
  );
}
