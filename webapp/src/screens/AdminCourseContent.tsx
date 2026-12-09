import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { t, type Lang } from "../i18n";
import { getCourse, adminAddLesson, adminDeleteLesson } from "../api";
import type { CourseLessonRef } from "../types";

/**
 * [Y2] Kurs DARS muharriri — admin kursni saqlagach (EDIT) shu yerdan dars
 * qo'shadi (sarlavha + matn). Backend `POST /admin/courses/:id/lessons` tayyor
 * edi, klient qadami yo'q edi (dormant). Materiallardagi naqsh.
 */
export function AdminCourseContent({ courseId, lang }: { courseId: string; lang: Lang }) {
  const [lessons, setLessons] = useState<CourseLessonRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState("");

  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(""), 2400);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void getCourse(courseId, lang)
      .then((c) => alive && setLessons(c.lessons))
      .catch(() => alive && setLessons([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [courseId, lang, tick]);

  const save = async () => {
    if (busy || !title.trim()) {
      if (!title.trim()) flash(t(lang, "admin_course_need_title"));
      return;
    }
    setBusy(true);
    try {
      // [O5] Dars joriy interfeys tilida saqlanadi (uz-hardcode o'rniga).
      await adminAddLesson(courseId, {
        translations: [{ lang, title: title.trim(), body: body.trim() }],
      });
      setTitle("");
      setBody("");
      setAdding(false);
      setTick((n) => n + 1);
    } catch {
      flash(t(lang, "admin_course_save_err"));
    } finally {
      setBusy(false);
    }
  };

  const del = async (id: string) => {
    if (typeof window !== "undefined" && !window.confirm(t(lang, "admin_delete_confirm"))) return;
    try {
      await adminDeleteLesson(id);
      setTick((n) => n + 1);
    } catch {
      flash(t(lang, "admin_course_save_err"));
    }
  };

  return (
    <div style={{ marginTop: 6, marginBottom: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 800, color: "var(--text)", marginBottom: 4 }}>
        {t(lang, "admin_course_lessons")}
      </div>
      <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 12, lineHeight: 1.4 }}>
        {t(lang, "admin_course_hint")}
      </div>

      {loading ? (
        <div style={{ textAlign: "center", padding: 18, color: "var(--faint)", fontSize: 12.5 }}>
          {t(lang, "loading")}
        </div>
      ) : (
        <>
          {lessons.length === 0 && (
            <div
              style={{
                textAlign: "center",
                padding: 14,
                color: "var(--muted)",
                fontSize: 12.5,
                background: "var(--surface-2)",
                borderRadius: 12,
                marginBottom: 12,
              }}
            >
              {t(lang, "admin_course_empty")}
            </div>
          )}
          {lessons.map((l, ix) => (
            <div
              key={l.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                border: "1px solid var(--border)",
                borderRadius: 12,
                background: "var(--surface)",
                padding: "11px 12px",
                marginBottom: 8,
              }}
            >
              <span
                style={{
                  flex: "none",
                  width: 22,
                  height: 22,
                  borderRadius: 999,
                  background: "var(--surface-2)",
                  color: "var(--course, #2AABEE)",
                  display: "grid",
                  placeItems: "center",
                  fontSize: 11,
                  fontWeight: 900,
                }}
              >
                {ix + 1}
              </span>
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: 13,
                  fontWeight: 650,
                  color: "var(--text)",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {l.title}
              </span>
              <button
                onClick={() => void del(l.id)}
                aria-label={t(lang, "admin_delete")}
                style={{
                  flex: "none",
                  width: 28,
                  height: 28,
                  border: "none",
                  borderRadius: 8,
                  background: "var(--surface-2)",
                  cursor: "pointer",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon name="trash" color="#ef4444" size={14} />
              </button>
            </div>
          ))}

          {!adding ? (
            <button
              onClick={() => setAdding(true)}
              style={{
                width: "100%",
                marginTop: 8,
                border: "1px dashed var(--border)",
                borderRadius: 12,
                background: "var(--surface-2)",
                color: "var(--course, #2AABEE)",
                fontWeight: 750,
                fontSize: 13,
                padding: 12,
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              + {t(lang, "admin_course_add")}
            </button>
          ) : (
            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: 13,
                background: "var(--surface)",
                padding: 13,
                marginTop: 8,
              }}
            >
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t(lang, "admin_course_title_ph")}
                style={{
                  width: "100%",
                  border: "1px solid var(--border)",
                  borderRadius: 9,
                  padding: "10px 11px",
                  fontSize: 13,
                  background: "var(--surface)",
                  color: "var(--text)",
                  outline: "none",
                  fontFamily: "inherit",
                  boxSizing: "border-box",
                  marginBottom: 8,
                }}
              />
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={4}
                placeholder={t(lang, "admin_course_body_ph")}
                style={{
                  width: "100%",
                  border: "1px solid var(--border)",
                  borderRadius: 10,
                  padding: "10px 11px",
                  fontSize: 13,
                  background: "var(--surface)",
                  color: "var(--text)",
                  outline: "none",
                  fontFamily: "inherit",
                  resize: "vertical",
                  boxSizing: "border-box",
                }}
              />
              <div style={{ display: "flex", gap: 8, marginTop: 11 }}>
                <button
                  onClick={() => void save()}
                  disabled={busy}
                  style={{
                    flex: 1,
                    border: "none",
                    borderRadius: 11,
                    background: "var(--course, #2AABEE)",
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: 13,
                    padding: 11,
                    cursor: busy ? "default" : "pointer",
                    opacity: busy ? 0.6 : 1,
                    fontFamily: "inherit",
                  }}
                >
                  {busy ? t(lang, "loading") : t(lang, "admin_save")}
                </button>
                <button
                  onClick={() => {
                    setAdding(false);
                    setTitle("");
                    setBody("");
                  }}
                  style={{
                    flex: "none",
                    border: "1px solid var(--border)",
                    borderRadius: 11,
                    background: "var(--surface-2)",
                    color: "var(--text)",
                    fontWeight: 700,
                    fontSize: 13,
                    padding: "11px 16px",
                    cursor: "pointer",
                    fontFamily: "inherit",
                  }}
                >
                  {t(lang, "admin_cancel")}
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {msg && (
        <div
          style={{
            marginTop: 10,
            fontSize: 12,
            fontWeight: 700,
            color: "var(--course, #2AABEE)",
            textAlign: "center",
          }}
        >
          {msg}
        </div>
      )}
    </div>
  );
}
