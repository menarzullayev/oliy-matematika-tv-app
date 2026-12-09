import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import {
  getApprovedExamQuestions,
  getOfficialAssets,
  searchLibrary,
  solveImage,
  submitExamQuestion,
  verifyOfficialHandle,
  type ApprovedExamQuestion,
  type LibraryProblem,
  type OfficialAsset,
  type SolveOutcome,
  type VerifyHandleResult,
} from "../api";

/**
 * Asboblar: rasmdan yechim (F1), kutubxona (F6), imtihon savollari (F5), rasmiy kanallar (F9).
 * Halollik: solver tasdiqlanmagan bo'lsa buni aniq ko'rsatadi; bo'sh holatlar fabrikatsiyasiz;
 * server xatolari (masalan, "yoqilmagan") foydalanuvchiga o'z matni bilan chiqadi (toast: api.ts).
 */
type Tab = "solver" | "library" | "exam" | "official";
const MAX_BYTES = 8 * 1024 * 1024;

const card: React.CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: 14,
  padding: 12,
  marginBottom: 10,
  boxShadow: "var(--shadow)",
};
const input: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  border: "1.5px solid var(--border)",
  borderRadius: 12,
  padding: 11,
  fontSize: 14,
  background: "var(--surface)",
  color: "var(--text)",
};
const primary: React.CSSProperties = {
  width: "100%",
  border: "none",
  borderRadius: 13,
  background: "var(--live)",
  color: "#fff",
  fontWeight: 800,
  fontSize: 15,
  padding: 13,
  cursor: "pointer",
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function Solver({ lang }: { lang: Lang }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<SolveOutcome | null>(null);
  const [tooBig, setTooBig] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  async function run() {
    if (!file || busy) return;
    setBusy(true);
    setOut(null);
    try {
      setOut(await solveImage(await fileToBase64(file), lang));
    } catch {
      /* xabar toast orqali (api.ts) ko'rsatildi */
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <input
        ref={ref}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          setOut(null);
          if (f && f.size > MAX_BYTES) {
            setTooBig(true);
            setFile(null);
          } else {
            setTooBig(false);
            setFile(f);
          }
        }}
      />
      <button
        onClick={() => ref.current?.click()}
        style={{
          ...primary,
          background: "var(--surface-2)",
          color: "var(--text)",
          marginBottom: 8,
        }}
      >
        {file ? file.name : t(lang, "tl_solver_pick")}
      </button>
      {tooBig && <p style={{ color: "#ef4444", fontSize: 13 }}>{t(lang, "tl_solver_big")}</p>}
      <button
        onClick={run}
        disabled={!file || busy}
        style={{ ...primary, opacity: !file || busy ? 0.5 : 1 }}
      >
        {busy ? "…" : t(lang, "tl_solver_run")}
      </button>
      {out?.status === "not_a_problem" && (
        <p style={{ marginTop: 12 }}>{t(lang, "tl_solver_nottask")}</p>
      )}
      {out?.status === "unreadable" && (
        <p style={{ marginTop: 12 }}>{t(lang, "tl_solver_unreadable")}</p>
      )}
      {out?.status === "check_unsupported" && (
        <p style={{ marginTop: 12 }}>{t(lang, "tl_solver_check")}</p>
      )}
      {out?.status === "solved" && out.solution && (
        <div style={{ ...card, marginTop: 12 }}>
          <div style={{ fontWeight: 800, marginBottom: 6 }}>{t(lang, "tl_solver_steps")}</div>
          <ol style={{ paddingLeft: 18, margin: 0, fontSize: 14, lineHeight: 1.45 }}>
            {out.solution.steps.map((s, i) => (
              <li key={i} style={{ marginBottom: 6, whiteSpace: "pre-wrap" }}>
                {s}
              </li>
            ))}
          </ol>
          <div style={{ marginTop: 8, fontWeight: 800 }}>
            {t(lang, "tl_solver_answer")}: {out.solution.finalAnswer}
          </div>
          <div
            style={{
              marginTop: 6,
              fontSize: 12,
              fontWeight: 700,
              color: out.verified ? "#16a34a" : "#f59e0b",
            }}
          >
            {out.verified ? t(lang, "tl_solver_verified") : t(lang, "tl_solver_unverified")}
          </div>
        </div>
      )}
    </div>
  );
}

function Library({ lang }: { lang: Lang }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<LibraryProblem[] | null>(null);
  useEffect(() => {
    const id = setTimeout(() => {
      searchLibrary(q)
        .then(setRows)
        .catch(() => setRows([]));
    }, 300);
    return () => clearTimeout(id);
  }, [q]);
  return (
    <div>
      <input
        style={{ ...input, marginBottom: 10 }}
        value={q}
        placeholder={t(lang, "tl_lib_search")}
        onChange={(e) => setQ(e.target.value)}
        maxLength={80}
      />
      {rows && rows.length === 0 && (
        <p style={{ color: "var(--muted)", fontSize: 13 }}>{t(lang, "tl_lib_empty")}</p>
      )}
      {rows?.map((r) => (
        <details key={r.id} style={card}>
          <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 14 }}>
            <span style={{ color: "var(--muted)", marginRight: 6 }}>{r.topic}</span>
            {r.statement}
          </summary>
          <ol style={{ paddingLeft: 18, fontSize: 14 }}>
            {r.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <b>
            {t(lang, "tl_lib_answer")}: {r.finalAnswer}
          </b>
        </details>
      ))}
    </div>
  );
}

function Exam({ lang }: { lang: Lang }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<ApprovedExamQuestion[]>([]);
  useEffect(() => {
    getApprovedExamQuestions()
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  async function send() {
    if (busy) return;
    setBusy(true);
    try {
      await submitExamQuestion(name, text);
      setSent(true);
      setText("");
    } catch {
      /* toast */
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <p style={{ fontSize: 12, opacity: 0.7, marginTop: 0 }}>{t(lang, "tl_exam_note")}</p>
      <input
        style={{ ...input, marginBottom: 8 }}
        value={name}
        placeholder={t(lang, "tl_exam_name")}
        onChange={(e) => setName(e.target.value)}
        maxLength={80}
      />
      <textarea
        style={{ ...input, minHeight: 90, marginBottom: 8 }}
        value={text}
        placeholder={t(lang, "tl_exam_text")}
        onChange={(e) => setText(e.target.value)}
        maxLength={2000}
      />
      <button
        onClick={send}
        disabled={busy || name.trim().length < 2 || text.trim().length < 15}
        style={{
          ...primary,
          opacity: busy || name.trim().length < 2 || text.trim().length < 15 ? 0.5 : 1,
        }}
      >
        {t(lang, "tl_exam_send")}
      </button>
      {sent && <p style={{ color: "#16a34a", fontSize: 13 }}>{t(lang, "tl_exam_sent")}</p>}
      <div style={{ fontWeight: 800, margin: "16px 0 8px" }}>{t(lang, "tl_exam_approved")}</div>
      {rows.map((r) => (
        <div key={r.id} style={card}>
          <div style={{ fontSize: 12, color: "var(--muted)" }}>{r.examName}</div>
          <div style={{ whiteSpace: "pre-wrap", fontSize: 14 }}>{r.text}</div>
        </div>
      ))}
    </div>
  );
}

function Official({ lang }: { lang: Lang }) {
  const [list, setList] = useState<OfficialAsset[]>([]);
  const [h, setH] = useState("");
  const [res, setRes] = useState<VerifyHandleResult | null>(null);
  useEffect(() => {
    getOfficialAssets()
      .then(setList)
      .catch(() => setList([]));
  }, []);
  async function check() {
    setRes(null);
    try {
      setRes(await verifyOfficialHandle(h));
    } catch {
      /* toast */
    }
  }
  const msg = res
    ? res.status === "official"
      ? `✅ ${t(lang, "tl_off_official")}: ${res.title}`
      : res.status === "invalid"
        ? t(lang, "tl_off_invalid")
        : `⚠️ ${t(lang, "tl_off_notlisted")}`
    : "";
  return (
    <div>
      <input
        style={{ ...input, marginBottom: 8 }}
        value={h}
        placeholder={t(lang, "tl_off_ph")}
        onChange={(e) => setH(e.target.value)}
        maxLength={200}
      />
      <button
        onClick={check}
        disabled={!h.trim()}
        style={{ ...primary, opacity: h.trim() ? 1 : 0.5 }}
      >
        {t(lang, "tl_off_check")}
      </button>
      {msg && <p style={{ fontWeight: 700 }}>{msg}</p>}
      <div style={{ fontWeight: 800, margin: "16px 0 8px" }}>{t(lang, "tl_off_list")}</div>
      {list.map((a) => (
        <div key={a.handle} style={card}>
          <b>{a.title}</b> <span style={{ color: "var(--muted)" }}>@{a.handle}</span>
        </div>
      ))}
    </div>
  );
}

export function Tools({ lang }: { lang: Lang }) {
  const [tab, setTab] = useState<Tab>("solver");
  const tabs: { id: Tab; key: "tl_solver" | "tl_library" | "tl_exam" | "tl_official" }[] = [
    { id: "solver", key: "tl_solver" },
    { id: "library", key: "tl_library" },
    { id: "exam", key: "tl_exam" },
    { id: "official", key: "tl_official" },
  ];
  return (
    <div style={{ padding: "10px 16px 40px", maxWidth: 640, margin: "0 auto" }}>
      <div
        className="noscroll"
        style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 12 }}
      >
        {tabs.map((x) => (
          <button
            key={x.id}
            onClick={() => setTab(x.id)}
            style={{
              flex: "0 0 auto",
              border: "1.5px solid " + (tab === x.id ? "var(--live)" : "var(--border)"),
              background: tab === x.id ? "var(--surface-2)" : "var(--surface)",
              color: "var(--text)",
              borderRadius: 999,
              padding: "7px 12px",
              fontWeight: 700,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {t(lang, x.key)}
          </button>
        ))}
      </div>
      {tab === "solver" && <Solver lang={lang} />}
      {tab === "library" && <Library lang={lang} />}
      {tab === "exam" && <Exam lang={lang} />}
      {tab === "official" && <Official lang={lang} />}
    </div>
  );
}
