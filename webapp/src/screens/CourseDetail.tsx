import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import type { CourseDetail as CourseDetailType } from "../types";
import { courseAccent } from "./CourseList";

/**
 * Modul darsliklari — .dc.html spec `vals_course_detail` / `isCourseDetail`
 * (881-903) 1:1. Tepada tavsif + umumiy progress, "Darsliklar (N)" label,
 * har dars: soft-rang play ikonka, tag pill, sarlavha, holat meta,
 * "▷ Davom etish" / "✓ Tugatildi" badge.
 *
 * Immersive full-screen (SimIntro naqshi): o'zining fixed konteyneri +
 * ortga tugmasi. Real CourseDetail'да lessons[] (order/title/completed/tier)
 * bor — spec "steps/savol" meta o'rniga dars holati ko'rsatiladi.
 */

export function CourseDetail({
  lang,
  course,
  onOpenLesson,
  onBack,
}: {
  lang: Lang;
  course: CourseDetailType;
  onOpenLesson: (id: string) => void;
  onBack: () => void;
}) {
  const accent = courseAccent(course.id);
  const soft = softColor(accent, 0.14);
  const lessons = [...course.lessons].sort((a, b) => a.order - b.order);
  const completed = lessons.filter((l) => l.completed).length;
  const pct = course.lessonsCount > 0 ? Math.round((completed / course.lessonsCount) * 100) : 0;
  // Birinchi tugatilmagan dars — "davom etish" nishoni uchun.
  const resumeIdx = lessons.findIndex((l) => !l.completed);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--canvas)",
        color: "var(--text)",
        fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
      }}
    >
      <div className="noscroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}>
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 120px" }}>
          {/* Ortga */}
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

          {/* Sarlavha + tavsif + progress */}
          <div
            style={{
              borderRadius: 20,
              padding: "18px 16px",
              background: `linear-gradient(135deg, ${soft}, var(--surface))`,
              border: "1px solid var(--border)",
              boxShadow: "var(--shadow)",
              animation: "mpRise .3s ease both",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div
                style={{
                  width: 48,
                  height: 48,
                  flex: "none",
                  borderRadius: 14,
                  background: accent,
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon name="courses" color="#fff" size={26} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.2 }}>{course.title}</div>
                <div style={{ fontSize: 12, color: "var(--muted)", fontWeight: 700, marginTop: 3 }}>
                  {completed}/{course.lessonsCount} {t(lang, "lessons_completed")}
                </div>
              </div>
            </div>
            {course.description && (
              <p
                style={{ fontSize: 13, color: "var(--muted)", margin: "12px 0 0", lineHeight: 1.5 }}
              >
                {course.description}
              </p>
            )}
            <div
              style={{
                height: 6,
                borderRadius: 999,
                background: "var(--surface-2)",
                overflow: "hidden",
                marginTop: 14,
              }}
            >
              <div
                style={{
                  height: "100%",
                  width: `${pct}%`,
                  borderRadius: 999,
                  background: accent,
                  transition: "width .5s ease",
                }}
              />
            </div>
          </div>

          {/* Darsliklar label */}
          <div
            style={{
              fontSize: 12,
              fontWeight: 800,
              color: "var(--muted)",
              textTransform: "uppercase",
              letterSpacing: ".4px",
              margin: "20px 2px 11px",
            }}
          >
            {t(lang, "lessons_title")} ({course.lessonsCount})
          </div>

          {lessons.length === 0 && (
            <p style={{ opacity: 0.6, textAlign: "center", padding: "12px 0" }}>
              {t(lang, "no_lessons")}
            </p>
          )}

          {lessons.map((l, idx) => {
            const resume = !l.completed && idx === resumeIdx;
            return (
              <button
                key={l.id}
                onClick={() => onOpenLesson(l.id)}
                style={{
                  width: "100%",
                  textAlign: "left",
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: 15,
                  padding: 13,
                  marginBottom: 10,
                  display: "flex",
                  gap: 12,
                  cursor: "pointer",
                  boxShadow: "var(--shadow)",
                  animation: "mpRise .3s ease both",
                }}
              >
                <div
                  style={{
                    width: 38,
                    height: 38,
                    flex: "none",
                    borderRadius: 11,
                    background: l.completed ? softColor("#22c55e", 0.16) : soft,
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <Icon
                    name={l.completed ? "check" : "play"}
                    color={l.completed ? "#16a34a" : accent}
                    size={16}
                  />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <span
                    style={{
                      display: "inline-block",
                      fontSize: 10,
                      fontWeight: 700,
                      padding: "2px 8px",
                      borderRadius: 6,
                      background: "var(--surface-2)",
                      color: "var(--muted)",
                      marginBottom: 5,
                    }}
                  >
                    {course.category || t(lang, "lessons_title")} · {l.order}
                  </span>
                  <div style={{ fontSize: 13.5, fontWeight: 800, lineHeight: 1.25 }}>{l.title}</div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      marginTop: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span style={{ fontSize: 11, color: "var(--faint)", fontWeight: 600 }}>
                      {l.completed ? t(lang, "completed_state") : t(lang, "not_started_state")}
                    </span>
                    {resume && (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 800,
                          padding: "2px 8px",
                          borderRadius: 999,
                          background: "rgba(245,158,11,.15)",
                          color: "#d97706",
                        }}
                      >
                        ▷ {t(lang, "resume_lesson")}
                      </span>
                    )}
                    {l.completed && (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 800,
                          padding: "2px 8px",
                          borderRadius: 999,
                          background: "var(--correct-bg)",
                          color: "var(--green-d)",
                        }}
                      >
                        ✓ {t(lang, "completed_state")}
                      </span>
                    )}
                  </div>
                </div>
                <Icon
                  name="chevRight"
                  color="var(--faint)"
                  size={17}
                  style={{ flex: "none", alignSelf: "center" }}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
