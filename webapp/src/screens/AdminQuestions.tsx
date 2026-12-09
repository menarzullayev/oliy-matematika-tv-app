import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { t, type Lang } from "../i18n";
import { softColor } from "../theme";
import {
  getDraftQuestions,
  setDraftQuestions,
  getDraftModuleId,
  type DraftQuestion,
} from "./adminDraft";
import type { AdminTopicRow } from "../types";
import {
  adminGetTestDetail,
  adminListTopics,
  adminCreateTopic,
  adminAddQuestion,
  adminUpdateQuestion,
  adminDeleteQuestion,
  adminAddOption,
  adminUpdateOption,
  adminDeleteOption,
} from "../api";

/**
 * Admin — savol quruvchi. Vizual builder: savol matni, variantlar (2..6),
 * to'g'ri javobni belgilash, qo'shish/o'chirish, izoh.
 *
 * IKKI OQIM:
 *  - CREATE (testId YO'Q): savollar adminDraft store orqali AdminForm bilan
 *    bo'lishiladi, test bilan birga REAL saqlanadi (POST /admin/tests `questions`).
 *  - EDIT (testId BOR): mavjud savollar REAL backend'дан (GET /admin/tests/:id,
 *    admin-only, isCorrect bilan) yuklanadi; "Tayyor" bosilganda o'zgarishlar
 *    real CRUD orqali (add/update/delete savol+variant) SERVERGA yoziladi —
 *    hech narsa yo'qolib qolmaydi/soxta saqlanmaydi.
 */

interface EditOpt {
  id?: string;
  text: string;
}
interface EditQ {
  id?: string;
  text: string;
  /** [T10] javob izohi (mashq rejimida darhol, review'da doim) */
  exp: string;
  /** [T17/T15] mavzu — mavzu kesimi va interleaving shunga tayanadi */
  topicId: string;
  opts: EditOpt[];
  correct: number;
  points: number;
  order: number;
}

const LETTERS = "ABCDEF";

function fromDraft(qs: DraftQuestion[]): EditQ[] {
  return qs.map((q, i) => ({
    text: q.text,
    exp: q.exp ?? "",
    topicId: q.topicId ?? "",
    opts: q.opts.map((o) => ({ text: o })),
    correct: q.correct,
    points: 1,
    order: i + 1,
  }));
}
function toDraft(qs: EditQ[]): DraftQuestion[] {
  return qs.map((q) => ({
    text: q.text,
    opts: q.opts.map((o) => o.text),
    correct: q.correct,
    exp: q.exp,
    topicId: q.topicId,
  }));
}

export function AdminQuestions({
  lang,
  testId,
  moduleId,
  onDone,
}: {
  lang: Lang;
  testId?: string;
  moduleId?: string | null;
  onDone: () => void;
}) {
  const [qs, setQs] = useState<EditQ[]>(() => (testId ? [] : fromDraft(getDraftQuestions())));
  const [original, setOriginal] = useState<EditQ[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [loading, setLoading] = useState(!!testId);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");
  // [T17] Test moduli mavzulari — savolga biriktirish uchun
  const [topics, setTopics] = useState<AdminTopicRow[]>([]);
  const [modId, setModId] = useState<string | null>(moduleId ?? getDraftModuleId());
  const [newTopic, setNewTopic] = useState("");
  const [topicBusy, setTopicBusy] = useState(false);

  useEffect(() => {
    if (!modId) return;
    let alive = true;
    void adminListTopics(modId)
      .then((rows) => {
        if (alive) setTopics(rows);
      })
      .catch(() => {
        /* mavzu ro'yxati yo'q — tanlagich yashiriladi */
      });
    return () => {
      alive = false;
    };
  }, [modId]);

  useEffect(() => {
    if (!testId) return;
    let alive = true;
    setLoading(true);
    void (async () => {
      try {
        const detail = await adminGetTestDetail(testId, lang);
        if (alive && detail.moduleId) setModId(detail.moduleId); // [T17]
        const loaded: EditQ[] = detail.questions.map((q) => ({
          id: q.id,
          text: q.content,
          exp: q.explanation ?? "", // [T10]
          topicId: q.topicId ?? "", // [T17]
          points: q.points,
          order: q.order,
          opts: q.options.map((o) => ({ id: o.id, text: o.text })),
          correct: Math.max(
            0,
            q.options.findIndex((o) => o.isCorrect),
          ),
        }));
        if (alive) {
          setQs(loaded.map((q) => ({ ...q, opts: q.opts.map((o) => ({ ...o })) })));
          setOriginal(loaded.map((q) => ({ ...q, opts: q.opts.map((o) => ({ ...o })) })));
        }
      } catch {
        /* xato toast api.ts orqali */
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shortcut: effect dependency list kept as written (changing it changes when the effect runs); review per screen
  }, [testId]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2400);
  }

  async function done() {
    if (!testId) {
      setDraftQuestions(toDraft(qs));
      onDone();
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      const originalIds = new Set(original.map((q) => q.id).filter(Boolean) as string[]);
      const currentIds = new Set(qs.map((q) => q.id).filter(Boolean) as string[]);

      // O'chirilgan savollar (asl ro'yxatda bor, joriyда yo'q).
      for (const oq of original) {
        if (oq.id && !currentIds.has(oq.id)) await adminDeleteQuestion(oq.id);
      }

      for (const [qi, q] of qs.entries()) {
        const text = q.text.trim();
        const validOpts = q.opts.filter((o) => o.text.trim());
        if (!text || validOpts.length < 2) continue; // to'liqsiz savol — o'tkazib yuboriladi

        if (!q.id) {
          // Yangi savol — variantlar bilan birga qo'shiladi.
          await adminAddQuestion(testId, {
            order: qi + 1,
            points: q.points || 1,
            topicId: q.topicId || null, // [T17]
            translations: [{ lang: "uz", content: text, explanation: q.exp.trim() || null }],
            options: validOpts.map((o, oi) => ({
              order: oi + 1,
              isCorrect: oi === q.correct,
              translations: [{ lang, text: o.text.trim() }],
            })),
          });
          continue;
        }

        const orig = original.find((o) => o.id === q.id);
        const changed =
          !orig ||
          orig.text !== text ||
          orig.order !== qi + 1 ||
          orig.points !== q.points ||
          orig.exp !== q.exp ||
          orig.topicId !== q.topicId;
        if (changed) {
          await adminUpdateQuestion(q.id, {
            order: qi + 1,
            points: q.points || 1,
            topicId: q.topicId || null, // [T17]
            translations: [{ lang, content: text, explanation: q.exp.trim() || null }], // [O6]
          });
        }

        // Variantlar reconciliation.
        const origOptIds = new Set((orig?.opts ?? []).map((o) => o.id).filter(Boolean) as string[]);
        const curOptIds = new Set(q.opts.map((o) => o.id).filter(Boolean) as string[]);
        for (const oo of orig?.opts ?? []) {
          if (oo.id && !curOptIds.has(oo.id)) await adminDeleteOption(oo.id);
        }
        for (const [oi, o] of q.opts.entries()) {
          const ot = o.text.trim();
          if (!ot) continue;
          const isCorrect = oi === q.correct;
          if (!o.id) {
            await adminAddOption(q.id, {
              order: oi + 1,
              isCorrect,
              translations: [{ lang, text: ot }],
            });
            continue;
          }
          const origOpt = orig?.opts.find((x) => x.id === o.id);
          if (!origOpt || origOpt.text !== ot || !origOptIds.has(o.id)) {
            await adminUpdateOption(o.id, {
              order: oi + 1,
              isCorrect,
              translations: [{ lang, text: ot }],
            });
          } else {
            // Matn o'zgarmagan bo'lsa ham to'g'ri-javob belgisi o'zgargan bo'lishi mumkin.
            await adminUpdateOption(o.id, { order: oi + 1, isCorrect });
          }
        }
      }
      onDone();
    } catch {
      flash(t(lang, "admin_q_save_error"));
    } finally {
      setSaving(false);
    }
  }

  const mut = (fn: (list: EditQ[]) => EditQ[]) =>
    setQs((p) => fn(p.map((q) => ({ ...q, opts: q.opts.map((o) => ({ ...o })) }))));

  /** [T17] Joyida yangi mavzu yaratish — modul bor bo'lsa. */
  async function createTopicInline() {
    const name = newTopic.trim();
    if (!modId || name.length < 2 || topicBusy) return;
    setTopicBusy(true);
    try {
      const { id } = await adminCreateTopic({
        moduleId: modId,
        translations: [{ lang: "uz", name }],
      });
      setTopics((prev) => [...prev, { id, moduleId: modId, name, questionCount: 0 }]);
      setNewTopic("");
      flash(t(lang, "admin_q_topic_added"));
    } catch {
      /* xato toast api.ts orqali */
    } finally {
      setTopicBusy(false);
    }
  }

  function addQuestion() {
    setQs((p) => [
      ...p,
      {
        text: "",
        exp: "",
        topicId: "",
        opts: [{ text: "" }, { text: "" }],
        correct: 0,
        points: 1,
        order: p.length + 1,
      },
    ]);
    setOpen(qs.length);
  }
  const setField = (i: number, v: string) => mut((l) => ((l[i] = { ...l[i], text: v }), l));
  const setExp = (i: number, v: string) => mut((l) => ((l[i] = { ...l[i], exp: v }), l)); // [T10]
  const setTopic = (i: number, v: string) => mut((l) => ((l[i] = { ...l[i], topicId: v }), l)); // [T17]
  const setCorrect = (i: number, oi: number) => mut((l) => ((l[i] = { ...l[i], correct: oi }), l));
  const setOpt = (i: number, oi: number, v: string) =>
    mut((l) => ((l[i].opts[oi] = { ...l[i].opts[oi], text: v }), l));
  const addOpt = (i: number) =>
    mut((l) => (l[i].opts.length < 6 && l[i].opts.push({ text: "" }), l));
  const delOpt = (i: number, oi: number) =>
    mut((l) => {
      if (l[i].opts.length > 2) {
        l[i].opts.splice(oi, 1);
        if (l[i].correct >= l[i].opts.length) l[i].correct = l[i].opts.length - 1;
      }
      return l;
    });
  const delQuestion = (i: number) => {
    mut((l) => (l.splice(i, 1), l));
    setOpen(null);
  };

  if (loading) {
    return (
      <div
        style={{
          maxWidth: 560,
          margin: "0 auto",
          padding: "40px 20px",
          textAlign: "center",
          color: "var(--faint)",
          fontSize: 13,
        }}
      >
        {t(lang, "loading")}
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "8px 16px 96px" }}>
      <div style={{ marginBottom: 13 }}>
        <div style={{ fontSize: 16, fontWeight: 850, color: "var(--text)" }}>
          {t(lang, "admin_q_title")}
        </div>
        <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
          {qs.length} {t(lang, "admin_q_count")}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: 9,
          background: softColor("#2AABEE", 0.1),
          border: `1px solid ${softColor("#2AABEE", 0.28)}`,
          borderRadius: 13,
          padding: "12px 13px",
          marginBottom: 14,
        }}
      >
        <Icon name="checkCircle" color="#2AABEE" size={17} />
        <span style={{ fontSize: 12, color: "var(--text)", lineHeight: 1.4 }}>
          {t(lang, testId ? "admin_q_saved_real" : "admin_q_saved_with_test")}
        </span>
      </div>

      {qs.length === 0 && (
        <div
          style={{
            textAlign: "center",
            padding: "34px 20px",
            color: "var(--faint)",
            fontSize: 13,
            lineHeight: 1.5,
          }}
        >
          {t(lang, "admin_q_empty")}
        </div>
      )}

      {qs.map((q, i) => {
        const isOpen = open === i;
        const preview = q.text.trim() || t(lang, "admin_q_placeholder");
        return (
          <div
            key={i}
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 15,
              marginBottom: 10,
              boxShadow: "var(--shadow)",
              overflow: "hidden",
            }}
          >
            <button
              onClick={() => setOpen(isOpen ? null : i)}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: 13,
                border: "none",
                background: "none",
                cursor: "pointer",
                textAlign: "left",
                fontFamily: "inherit",
              }}
            >
              <span
                style={{
                  width: 26,
                  height: 26,
                  flex: "none",
                  borderRadius: 8,
                  background: "var(--surface-2)",
                  display: "grid",
                  placeItems: "center",
                  fontSize: 12,
                  fontWeight: 800,
                  color: "var(--muted)",
                }}
              >
                {i + 1}
              </span>
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: 13,
                  fontWeight: 650,
                  color: "var(--text)",
                  lineHeight: 1.35,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {preview}
              </span>
              <span
                style={{
                  transform: isOpen ? "rotate(180deg)" : "none",
                  transition: ".2s",
                  display: "inline-flex",
                }}
              >
                <Icon name="arrowDown" color="var(--faint)" size={18} />
              </span>
            </button>
            {isOpen && (
              <div style={{ padding: "0 13px 14px" }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: "var(--muted)",
                    margin: "2px 0 6px",
                  }}
                >
                  {t(lang, "admin_q_text_label")}
                </div>
                <input
                  value={q.text}
                  onChange={(e) => setField(i, e.target.value)}
                  placeholder={t(lang, "admin_q_text_ph")}
                  style={{
                    width: "100%",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: "12px 11px",
                    fontSize: 13,
                    background: "var(--surface-2)",
                    color: "var(--text)",
                    outline: "none",
                    fontFamily: "inherit",
                    lineHeight: 1.4,
                  }}
                />
                {/* [T17] Mavzu — mavzu kesimi (AttemptReview) va interleaving shunga tayanadi */}
                {modId && (
                  <>
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: "var(--muted)",
                        margin: "10px 0 6px",
                      }}
                    >
                      🏷 {t(lang, "admin_q_topic_label")}
                    </div>
                    <div style={{ display: "flex", gap: 7 }}>
                      <select
                        value={q.topicId}
                        onChange={(e) => setTopic(i, e.target.value)}
                        style={{
                          flex: 1,
                          border: "1px solid var(--border)",
                          borderRadius: 10,
                          padding: "11px 10px",
                          fontSize: 12.5,
                          background: "var(--surface-2)",
                          color: "var(--text)",
                          fontFamily: "inherit",
                        }}
                      >
                        <option value="">{t(lang, "admin_q_topic_none")}</option>
                        {topics.map((tp) => (
                          <option key={tp.id} value={tp.id}>
                            {tp.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {topics.length === 0 && (
                      <div
                        style={{
                          fontSize: 10.5,
                          color: "var(--faint)",
                          marginTop: 5,
                          lineHeight: 1.4,
                        }}
                      >
                        {t(lang, "admin_q_topic_empty")}
                      </div>
                    )}
                  </>
                )}

                {/* [T10] Izoh — nega shu javob to'g'ri (mashqda darhol, tahlilda doim) */}
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: "var(--muted)",
                    margin: "10px 0 6px",
                  }}
                >
                  💡 {t(lang, "admin_q_exp_label")}
                </div>
                <textarea
                  value={q.exp}
                  onChange={(e) => setExp(i, e.target.value)}
                  placeholder={t(lang, "admin_q_exp_ph")}
                  rows={2}
                  style={{
                    width: "100%",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: "10px 11px",
                    fontSize: 12.5,
                    background: "var(--surface-2)",
                    color: "var(--text)",
                    outline: "none",
                    fontFamily: "inherit",
                    lineHeight: 1.45,
                    resize: "vertical",
                  }}
                />

                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: "var(--muted)",
                    margin: "12px 0 4px",
                  }}
                >
                  {t(lang, "admin_q_correct_hint")}
                </div>
                {q.opts.map((o, oi) => {
                  const correct = oi === q.correct;
                  return (
                    <div
                      key={oi}
                      style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 7 }}
                    >
                      <button
                        onClick={() => setCorrect(i, oi)}
                        style={{
                          flex: "none",
                          width: 26,
                          height: 26,
                          borderRadius: 8,
                          display: "grid",
                          placeItems: "center",
                          cursor: "pointer",
                          border: `2px solid ${correct ? "#16a34a" : "var(--border)"}`,
                          background: correct ? "#16a34a" : "transparent",
                          color: "#fff",
                          fontWeight: 800,
                          fontSize: 12,
                        }}
                      >
                        {LETTERS[oi]}
                      </button>
                      <input
                        value={o.text}
                        onChange={(e) => setOpt(i, oi, e.target.value)}
                        placeholder={t(lang, "admin_q_opt_ph")}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          border: `1px solid ${correct ? softColor("#16a34a", 0.5) : "var(--border)"}`,
                          borderRadius: 9,
                          padding: "9px 10px",
                          fontSize: 13,
                          background: "var(--surface-2)",
                          color: "var(--text)",
                          outline: "none",
                          fontFamily: "inherit",
                        }}
                      />
                      {q.opts.length > 2 && (
                        <button
                          onClick={() => delOpt(i, oi)}
                          style={{
                            width: 30,
                            height: 30,
                            flex: "none",
                            border: "1px solid var(--border)",
                            borderRadius: 8,
                            background: "var(--surface)",
                            display: "grid",
                            placeItems: "center",
                            cursor: "pointer",
                          }}
                        >
                          <Icon name="ban" color="var(--faint)" size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}
                {q.opts.length < 6 && (
                  <button
                    onClick={() => addOpt(i)}
                    style={{
                      marginTop: 9,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      border: "1px dashed var(--border)",
                      borderRadius: 9,
                      background: "none",
                      color: "var(--muted)",
                      fontSize: 12,
                      fontWeight: 700,
                      padding: "8px 12px",
                      cursor: "pointer",
                      fontFamily: "inherit",
                    }}
                  >
                    <Icon name="plus" color="var(--muted)" size={14} />
                    {t(lang, "admin_q_add_opt")}
                  </button>
                )}

                <button
                  onClick={() => delQuestion(i)}
                  style={{
                    marginTop: 14,
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 7,
                    border: "none",
                    borderRadius: 10,
                    background: "var(--wrong-bg)",
                    color: "#ef4444",
                    fontWeight: 750,
                    fontSize: 12.5,
                    padding: 10,
                    cursor: "pointer",
                    fontFamily: "inherit",
                  }}
                >
                  <Icon name="trash" color="#ef4444" size={15} />
                  {t(lang, "admin_q_delete")}
                </button>
              </div>
            )}
          </div>
        );
      })}

      {/* [T17] Modul mavzulari — bo'sh bo'lsa admin shu yerdan qo'shadi */}
      {modId && (
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 13,
            padding: 12,
            marginBottom: 12,
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 800, color: "var(--muted)", marginBottom: 7 }}>
            🏷 {t(lang, "admin_q_topics_hdr")} ({topics.length})
          </div>
          <div style={{ display: "flex", gap: 7 }}>
            <input
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder={t(lang, "admin_q_topic_ph")}
              style={{
                flex: 1,
                border: "1px solid var(--border)",
                borderRadius: 10,
                padding: "10px 11px",
                fontSize: 12.5,
                background: "var(--surface-2)",
                color: "var(--text)",
                outline: "none",
                fontFamily: "inherit",
              }}
            />
            <button
              onClick={() => void createTopicInline()}
              disabled={topicBusy || newTopic.trim().length < 2}
              style={{
                flex: "none",
                border: "none",
                borderRadius: 10,
                background: "var(--brand)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 12.5,
                padding: "10px 14px",
                cursor: "pointer",
                opacity: topicBusy || newTopic.trim().length < 2 ? 0.55 : 1,
              }}
            >
              +
            </button>
          </div>
        </div>
      )}

      <button
        onClick={addQuestion}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          border: "1px dashed var(--brand)",
          borderRadius: 13,
          background: "var(--surface)",
          color: "var(--brand)",
          fontWeight: 800,
          fontSize: 14,
          padding: 13,
          cursor: "pointer",
          margin: "4px 0 12px",
          fontFamily: "inherit",
        }}
      >
        <Icon name="plus" color="var(--brand)" size={18} />
        {t(lang, "admin_q_add")}
      </button>
      <button
        onClick={() => void done()}
        disabled={saving}
        style={{
          width: "100%",
          border: "none",
          borderRadius: 14,
          background: "var(--brand)",
          color: "#fff",
          fontWeight: 800,
          fontSize: 15,
          padding: 14,
          cursor: saving ? "default" : "pointer",
          opacity: saving ? 0.7 : 1,
          boxShadow: "0 8px 22px rgba(42,171,238,.28)",
          fontFamily: "inherit",
        }}
      >
        {saving ? t(lang, "loading") : t(lang, "admin_q_done")}
      </button>

      {toast && (
        <div
          style={{
            position: "fixed",
            left: "50%",
            bottom: 96,
            transform: "translateX(-50%)",
            zIndex: 30,
            background: "var(--text)",
            color: "var(--surface)",
            fontSize: 12.5,
            fontWeight: 700,
            padding: "10px 18px",
            borderRadius: 999,
            boxShadow: "0 10px 30px rgba(0,0,0,.28)",
            maxWidth: "82%",
            textAlign: "center",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
