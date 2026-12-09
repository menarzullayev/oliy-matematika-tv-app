import { useEffect, useState } from "react";
import { t, type Lang } from "../i18n";
import { getTests, adminGetTestDetail, adminUpdateLiveTest } from "../api";

/**
 * [Y2] Live-test SAVOL muharriri — mavjud live-test'ga savollar biriktiradi.
 * Backend (adminUpdateLiveTest questionIds) tayyor edi, klient qadami yo'q edi
 * (live-test savolsiz dormant). Savollar umumiy test bankidan olinadi: admin
 * bitta testni tanlaydi, uning savollari live-test'ga import qilinadi.
 */
export function AdminLiveContent({ liveTestId, lang }: { liveTestId: string; lang: Lang }) {
  const [tests, setTests] = useState<{ id: string; title: string }[]>([]);
  const [sel, setSel] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(""), 2600);
  };

  useEffect(() => {
    let alive = true;
    void getTests(lang)
      .then((rows) => alive && setTests(rows.map((r) => ({ id: r.id, title: r.title }))))
      .catch(() => alive && setTests([]));
    return () => {
      alive = false;
    };
  }, [lang]);

  const importFromTest = async () => {
    if (!sel || busy) return;
    setBusy(true);
    try {
      const detail = await adminGetTestDetail(sel, lang);
      const ids = detail.questions.map((q) => q.id);
      if (ids.length === 0) {
        flash(t(lang, "admin_live_no_q"));
        return;
      }
      await adminUpdateLiveTest(liveTestId, { questionIds: ids });
      setCount(ids.length);
      flash(t(lang, "admin_live_imported"));
    } catch {
      flash(t(lang, "admin_live_err"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ marginTop: 6, marginBottom: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 800, color: "var(--text)", marginBottom: 4 }}>
        {t(lang, "admin_live_questions")}
      </div>
      <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 12, lineHeight: 1.4 }}>
        {t(lang, "admin_live_hint")}
      </div>

      {count !== null && (
        <div
          style={{ fontSize: 12, fontWeight: 700, color: "var(--live, #ef4444)", marginBottom: 10 }}
        >
          {t(lang, "admin_live_current", { n: String(count) })}
        </div>
      )}

      <select
        value={sel}
        onChange={(e) => setSel(e.target.value)}
        style={{
          width: "100%",
          border: "1px solid var(--border)",
          borderRadius: 11,
          padding: "11px 12px",
          fontSize: 13.5,
          background: "var(--surface)",
          color: "var(--text)",
          outline: "none",
          fontFamily: "inherit",
          appearance: "auto",
          marginBottom: 9,
        }}
      >
        <option value="">{t(lang, "admin_live_pick_test")}</option>
        {tests.map((tst) => (
          <option key={tst.id} value={tst.id}>
            {tst.title}
          </option>
        ))}
      </select>

      <button
        onClick={() => void importFromTest()}
        disabled={busy || !sel}
        style={{
          width: "100%",
          border: "none",
          borderRadius: 11,
          background: "var(--live, #ef4444)",
          color: "#fff",
          fontWeight: 800,
          fontSize: 13,
          padding: 12,
          cursor: busy || !sel ? "default" : "pointer",
          opacity: busy || !sel ? 0.5 : 1,
          fontFamily: "inherit",
        }}
      >
        {busy ? t(lang, "loading") : t(lang, "admin_live_import")}
      </button>

      {msg && (
        <div
          style={{
            marginTop: 10,
            fontSize: 12,
            fontWeight: 700,
            color: "var(--live, #ef4444)",
            textAlign: "center",
          }}
        >
          {msg}
        </div>
      )}
    </div>
  );
}
