import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { t, type Lang } from "../i18n";
import {
  adminGetSimulatorDetail,
  adminCreateSituation,
  adminDeleteSituation,
  type AdminSimSituation,
} from "../api";
import type { StatDef } from "../types";

/**
 * [Y2] Simulyator SITUATSIYA muharriri — admin simulyatorni saqlagach (EDIT) shu
 * yerdan situatsiya + tanlovlar + statEffects qo'shadi. Ilgari faqat seed orqali
 * kirardi (dormant kod-bo'shliq). Materiallardagi AdminMaterialContent naqshi.
 */

interface DraftChoice {
  text: string;
  effects: Record<string, string>; // stat kaliti → delta (string input)
}

export function AdminSimContent({
  simulatorId,
  statDefs,
  lang,
}: {
  simulatorId: string;
  statDefs: StatDef[];
  lang: Lang;
}) {
  const [situations, setSituations] = useState<AdminSimSituation[]>([]);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [adding, setAdding] = useState(false);

  const [content, setContent] = useState("");
  const [choices, setChoices] = useState<DraftChoice[]>([
    { text: "", effects: {} },
    { text: "", effects: {} },
  ]);

  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(""), 2600);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void adminGetSimulatorDetail(simulatorId, lang)
      .then((d) => alive && setSituations(d.situations))
      .catch(() => alive && setSituations([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [simulatorId, lang, tick]);

  const resetForm = () => {
    setContent("");
    setChoices([
      { text: "", effects: {} },
      { text: "", effects: {} },
    ]);
    setAdding(false);
  };

  const save = async () => {
    if (busy) return;
    if (!content.trim()) {
      flash(t(lang, "admin_sim_need_content"));
      return;
    }
    const valid = choices.filter((c) => c.text.trim());
    if (valid.length < 2) {
      flash(t(lang, "admin_sim_need_choices"));
      return;
    }
    setBusy(true);
    try {
      // [O5] Kontent joriy interfeys tilida saqlanadi (admin til-tanlagichni
      // o'zgartirib har tilda kontent kirita oladi) — ilgari qattiq "uz" edi.
      await adminCreateSituation(simulatorId, {
        translations: [{ lang, content: content.trim() }],
        choices: valid.map((c) => {
          const effects: Record<string, number> = {};
          for (const [k, v] of Object.entries(c.effects)) {
            const n = Number(v);
            if (v.trim() && Number.isFinite(n) && n !== 0) effects[k] = n;
          }
          return { statEffects: effects, translations: [{ lang, text: c.text.trim() }] };
        }),
      });
      resetForm();
      setTick((n) => n + 1);
    } catch {
      flash(t(lang, "admin_sim_save_err"));
    } finally {
      setBusy(false);
    }
  };

  const del = async (id: string) => {
    if (typeof window !== "undefined" && !window.confirm(t(lang, "admin_delete_confirm"))) return;
    try {
      await adminDeleteSituation(id);
      setTick((n) => n + 1);
    } catch {
      flash(t(lang, "admin_sim_save_err"));
    }
  };

  const setEffect = (ci: number, key: string, val: string) => {
    setChoices((cs) =>
      cs.map((c, i) => (i === ci ? { ...c, effects: { ...c.effects, [key]: val } } : c)),
    );
  };

  return (
    <div style={{ marginTop: 6, marginBottom: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 800, color: "var(--text)", marginBottom: 4 }}>
        {t(lang, "admin_sim_situations")}
      </div>
      <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 12, lineHeight: 1.4 }}>
        {t(lang, "admin_sim_hint")}
      </div>

      {loading ? (
        <div style={{ textAlign: "center", padding: 18, color: "var(--faint)", fontSize: 12.5 }}>
          {t(lang, "loading")}
        </div>
      ) : (
        <>
          {situations.length === 0 && (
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
              {t(lang, "admin_sim_empty")}
            </div>
          )}
          {situations.map((s, ix) => (
            <div
              key={s.id}
              style={{
                border: "1px solid var(--border)",
                borderRadius: 13,
                background: "var(--surface)",
                padding: 12,
                marginBottom: 9,
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", gap: 9 }}>
                <span
                  style={{
                    flex: "none",
                    width: 22,
                    height: 22,
                    borderRadius: 999,
                    background: "var(--surface-2)",
                    color: "var(--sim, #8b5cf6)",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 11,
                    fontWeight: 900,
                  }}
                >
                  {ix + 1}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 12.5,
                      fontWeight: 650,
                      lineHeight: 1.4,
                      color: "var(--text)",
                    }}
                  >
                    {s.content}
                  </div>
                  <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 3 }}>
                    {s.choices.length} {t(lang, "admin_sim_choices_word")}
                  </div>
                </div>
                <button
                  onClick={() => void del(s.id)}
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
                color: "var(--sim, #8b5cf6)",
                fontWeight: 750,
                fontSize: 13,
                padding: 12,
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              + {t(lang, "admin_sim_add")}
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
              <div
                style={{ fontSize: 11.5, fontWeight: 800, color: "var(--muted)", marginBottom: 6 }}
              >
                {t(lang, "admin_sim_situation_text")}
              </div>
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={3}
                placeholder={t(lang, "admin_sim_situation_ph")}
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

              {choices.map((c, ci) => (
                <div
                  key={ci}
                  style={{ marginTop: 11, borderTop: "1px solid var(--border)", paddingTop: 10 }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "var(--muted)" }}>
                      {t(lang, "admin_sim_choice")} {ci + 1}
                    </span>
                    {choices.length > 2 && (
                      <button
                        onClick={() => setChoices((cs) => cs.filter((_, i) => i !== ci))}
                        style={{
                          marginLeft: "auto",
                          border: "none",
                          background: "none",
                          color: "#ef4444",
                          fontSize: 16,
                          cursor: "pointer",
                          lineHeight: 1,
                          padding: "0 4px",
                        }}
                        aria-label={t(lang, "admin_delete")}
                      >
                        ×
                      </button>
                    )}
                  </div>
                  <input
                    value={c.text}
                    onChange={(e) =>
                      setChoices((cs) =>
                        cs.map((x, i) => (i === ci ? { ...x, text: e.target.value } : x)),
                      )
                    }
                    placeholder={t(lang, "admin_sim_choice_ph")}
                    style={{
                      width: "100%",
                      border: "1px solid var(--border)",
                      borderRadius: 9,
                      padding: "9px 10px",
                      fontSize: 12.5,
                      background: "var(--surface)",
                      color: "var(--text)",
                      outline: "none",
                      fontFamily: "inherit",
                      boxSizing: "border-box",
                    }}
                  />
                  {statDefs.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 7 }}>
                      {statDefs.map((st) => (
                        <div
                          key={st.key}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 4,
                            background: "var(--surface-2)",
                            borderRadius: 8,
                            padding: "3px 6px",
                          }}
                        >
                          <span style={{ fontSize: 10, color: "var(--muted)", fontWeight: 700 }}>
                            {st.label || st.key}
                          </span>
                          <input
                            value={c.effects[st.key] ?? ""}
                            onChange={(e) =>
                              setEffect(ci, st.key, e.target.value.replace(/[^0-9-]/g, ""))
                            }
                            placeholder="0"
                            inputMode="numeric"
                            style={{
                              width: 38,
                              border: "1px solid var(--border)",
                              borderRadius: 6,
                              padding: "3px 5px",
                              fontSize: 11.5,
                              textAlign: "center",
                              background: "var(--surface)",
                              color: "var(--text)",
                              outline: "none",
                              fontFamily: "inherit",
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {choices.length < 4 && (
                <button
                  onClick={() => setChoices((cs) => cs.concat([{ text: "", effects: {} }]))}
                  style={{
                    marginTop: 10,
                    border: "none",
                    background: "none",
                    color: "var(--sim, #8b5cf6)",
                    fontSize: 12,
                    fontWeight: 750,
                    cursor: "pointer",
                    fontFamily: "inherit",
                  }}
                >
                  + {t(lang, "admin_sim_add_choice")}
                </button>
              )}

              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button
                  onClick={() => void save()}
                  disabled={busy}
                  style={{
                    flex: 1,
                    border: "none",
                    borderRadius: 11,
                    background: "var(--sim, #8b5cf6)",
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
                  onClick={resetForm}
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
            color: "var(--sim, #8b5cf6)",
            textAlign: "center",
          }}
        >
          {msg}
        </div>
      )}
    </div>
  );
}
