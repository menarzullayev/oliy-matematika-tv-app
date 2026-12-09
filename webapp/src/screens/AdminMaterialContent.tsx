import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Icon } from "../icons";
import { t, type Lang } from "../i18n";
import {
  getMaterialModule,
  getMaterialTopic,
  adminCreateMaterialTopic,
  adminDeleteMaterialTopic,
  adminUploadMaterialFile,
  adminRegisterTelegram,
  adminDeleteMaterialFile,
} from "../api";
import type { MaterialTopicRef, MaterialFileRef } from "../types";

/**
 * [A3/Y2] Material KONTENT muharriri — admin modulni saqlagach (EDIT) shu bo'lim
 * orqali MAVZU qo'shadi va mavzuga FAYL yuklaydi. Bu Y2'ning yadrosi: server
 * endpointlari (createTopic/upload) bor edi, klient qadami yo'q edi → bo'lim
 * konstruksiya bo'yicha bo'sh qolardi. Endi yozish yo'li to'liq ulangan.
 *
 * Fayl → base64 (FileReader), turi mime'dan aniqlanadi (pdf/audio/video).
 */

const MAX_BYTES = 10 * 1024 * 1024; // server bilan bir xil (MATERIAL_MAX_BYTES default)

function detectType(mime: string, name: string): "pdf" | "audio" | "video" | "image" | null {
  const m = (mime || "").toLowerCase();
  const n = (name || "").toLowerCase();
  if (m === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (m.startsWith("audio/") || /\.(mp3|m4a|ogg|wav)$/.test(n)) return "audio";
  if (m.startsWith("video/") || /\.(mp4|mov|webm|mkv)$/.test(n)) return "video";
  if (m.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif)$/.test(n)) return "image";
  return null;
}

function extOf(name: string, type: string): string {
  const dot = name.lastIndexOf(".");
  if (dot > 0) return name.slice(dot + 1).toLowerCase();
  return type === "pdf" ? "pdf" : type === "audio" ? "mp3" : "mp4";
}

function fmtSize(b: number): string {
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

export function AdminMaterialContent({ moduleId, lang }: { moduleId: string; lang: Lang }) {
  const [topics, setTopics] = useState<MaterialTopicRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [newTopic, setNewTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [msg, setMsg] = useState("");

  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(""), 2400);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void getMaterialModule(moduleId, lang)
      .then((m) => {
        if (alive) setTopics(m.topics);
      })
      .catch(() => {
        if (alive) setTopics([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [moduleId, lang, tick]);

  const addTopic = async () => {
    const name = newTopic.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      await adminCreateMaterialTopic(moduleId, { translations: [{ lang: "uz", name }] });
      setNewTopic("");
      setTick((n) => n + 1);
    } catch {
      /* xato toast api.ts orqali */
    } finally {
      setBusy(false);
    }
  };

  const delTopic = async (id: string) => {
    if (busy) return;
    if (typeof window !== "undefined" && !window.confirm(t(lang, "admin_delete_confirm"))) return;
    setBusy(true);
    try {
      await adminDeleteMaterialTopic(id);
      setTick((n) => n + 1);
    } catch {
      /* xato toast */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ marginTop: 6, marginBottom: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 800, color: "var(--text)", marginBottom: 4 }}>
        {t(lang, "admin_mat_content")}
      </div>
      <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 12, lineHeight: 1.4 }}>
        {t(lang, "admin_mat_content_hint")}
      </div>

      {loading ? (
        <div
          style={{ textAlign: "center", padding: "20px", color: "var(--faint)", fontSize: 12.5 }}
        >
          {t(lang, "loading")}
        </div>
      ) : (
        <>
          {topics.length === 0 && (
            <div
              style={{
                textAlign: "center",
                padding: "16px",
                color: "var(--muted)",
                fontSize: 12.5,
                background: "var(--surface-2)",
                borderRadius: 12,
                marginBottom: 12,
              }}
            >
              {t(lang, "admin_mat_no_topics")}
            </div>
          )}
          {topics.map((tp) => (
            <TopicRow
              key={tp.id}
              topic={tp}
              lang={lang}
              onChanged={() => setTick((n) => n + 1)}
              onDelete={() => void delTopic(tp.id)}
              onFlash={flash}
            />
          ))}

          {/* Yangi mavzu qo'shish */}
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <input
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void addTopic()}
              placeholder={t(lang, "admin_mat_topic_ph")}
              style={{
                flex: 1,
                border: "1px solid var(--border)",
                borderRadius: 11,
                padding: "11px 12px",
                fontSize: 13.5,
                background: "var(--surface)",
                color: "var(--text)",
                outline: "none",
                fontFamily: "inherit",
              }}
            />
            <button
              onClick={() => void addTopic()}
              disabled={busy || !newTopic.trim()}
              style={{
                flex: "none",
                border: "none",
                borderRadius: 11,
                background: "var(--material)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 13,
                padding: "0 16px",
                cursor: busy || !newTopic.trim() ? "default" : "pointer",
                opacity: busy || !newTopic.trim() ? 0.5 : 1,
                fontFamily: "inherit",
              }}
            >
              {t(lang, "admin_mat_add_topic")}
            </button>
          </div>
        </>
      )}

      {msg && (
        <div
          style={{
            marginTop: 10,
            fontSize: 12,
            fontWeight: 700,
            color: "var(--material)",
            textAlign: "center",
          }}
        >
          {msg}
        </div>
      )}
    </div>
  );
}

function TopicRow({
  topic,
  lang,
  onChanged,
  onDelete,
  onFlash,
}: {
  topic: MaterialTopicRef;
  lang: Lang;
  onChanged: () => void;
  onDelete: () => void;
  onFlash: (s: string) => void;
}) {
  const [files, setFiles] = useState<MaterialFileRef[]>([]);
  const [open, setOpen] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fileTick, setFileTick] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // [gibrid] Telegram file_id ro'yxatga olish (katta video/media)
  const [tgOpen, setTgOpen] = useState(false);
  const [tgFileId, setTgFileId] = useState("");
  const [tgName, setTgName] = useState("");
  const [tgType, setTgType] = useState<"video" | "audio" | "image">("video");
  const [tgGate, setTgGate] = useState<"channel" | "tier">("channel");
  const [tgBusy, setTgBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoadingFiles(true);
    void getMaterialTopic(topic.id, lang)
      .then((d) => {
        if (alive) setFiles(d.files);
      })
      .catch(() => {
        if (alive) setFiles([]);
      })
      .finally(() => {
        if (alive) setLoadingFiles(false);
      });
    return () => {
      alive = false;
    };
  }, [topic.id, lang, open, fileTick]);

  const onPick = useCallback(
    async (file: File) => {
      const type = detectType(file.type, file.name);
      if (!type) {
        onFlash(t(lang, "admin_mat_bad_type"));
        return;
      }
      if (file.size > MAX_BYTES) {
        onFlash(t(lang, "admin_mat_too_big"));
        return;
      }
      setUploading(true);
      try {
        const base64 = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => {
            const res = String(r.result || "");
            const comma = res.indexOf(",");
            resolve(comma >= 0 ? res.slice(comma + 1) : res);
          };
          r.onerror = () => reject(new Error("read"));
          r.readAsDataURL(file);
        });
        await adminUploadMaterialFile(topic.id, {
          type,
          ext: extOf(file.name, type),
          mime: file.type || undefined,
          base64,
          translations: [{ lang: "uz", name: file.name.replace(/\.[^.]+$/, "") }],
        });
        setFileTick((n) => n + 1);
        onChanged();
      } catch {
        onFlash(t(lang, "admin_mat_upload_err"));
      } finally {
        setUploading(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [topic.id, lang, onChanged, onFlash],
  );

  const delFile = async (id: string) => {
    if (typeof window !== "undefined" && !window.confirm(t(lang, "admin_delete_confirm"))) return;
    try {
      await adminDeleteMaterialFile(id);
      setFileTick((n) => n + 1);
      onChanged();
    } catch {
      onFlash(t(lang, "admin_mat_upload_err"));
    }
  };

  const registerTg = async () => {
    const fileId = tgFileId.trim();
    const name = tgName.trim();
    if (!fileId || !name || tgBusy) return;
    setTgBusy(true);
    try {
      await adminRegisterTelegram(topic.id, {
        type: tgType,
        fileId,
        gate: tgGate,
        translations: [{ lang: "uz", name }],
      });
      setTgFileId("");
      setTgName("");
      setTgOpen(false);
      setFileTick((n) => n + 1);
      onChanged();
    } catch {
      onFlash(t(lang, "admin_mat_upload_err"));
    } finally {
      setTgBusy(false);
    }
  };

  return (
    <div
      style={{
        border: "1px solid var(--border)",
        borderRadius: 13,
        background: "var(--surface)",
        marginBottom: 9,
        overflow: "hidden",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 12px" }}>
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            gap: 9,
            border: "none",
            background: "none",
            cursor: "pointer",
            textAlign: "left",
            fontFamily: "inherit",
            padding: 0,
          }}
        >
          <Icon name={open ? "arrowDown" : "chevRight"} color="var(--muted)" size={16} />
          <span
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 13.5,
              fontWeight: 700,
              color: "var(--text)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {topic.name}
          </span>
          <span style={{ fontSize: 11, color: "var(--faint)", flex: "none" }}>
            {topic.filesCount} {t(lang, "admin_mat_files_word")}
          </span>
        </button>
        <button
          onClick={onDelete}
          aria-label={t(lang, "admin_delete")}
          style={{
            flex: "none",
            width: 30,
            height: 30,
            border: "none",
            borderRadius: 9,
            background: "var(--surface-2)",
            cursor: "pointer",
            display: "grid",
            placeItems: "center",
          }}
        >
          <Icon name="trash" color="#ef4444" size={15} />
        </button>
      </div>

      {open && (
        <div style={{ padding: "0 12px 12px", borderTop: "1px solid var(--border)" }}>
          {loadingFiles ? (
            <div
              style={{ padding: "12px", fontSize: 12, color: "var(--faint)", textAlign: "center" }}
            >
              {t(lang, "loading")}
            </div>
          ) : (
            <>
              {files.length === 0 && (
                <div
                  style={{
                    padding: "12px 0",
                    fontSize: 12,
                    color: "var(--muted)",
                    textAlign: "center",
                  }}
                >
                  {t(lang, "admin_mat_no_files")}
                </div>
              )}
              {files.map((f) => (
                <div
                  key={f.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 9,
                    padding: "9px 0",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <Icon
                    name={f.type === "audio" ? "headphones" : f.type === "video" ? "play" : "doc"}
                    color="var(--material)"
                    size={16}
                  />
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: 12.5,
                      color: "var(--text)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {f.name}
                  </span>
                  <span style={{ fontSize: 10.5, color: "var(--faint)", flex: "none" }}>
                    {f.type.toUpperCase()} · {fmtSize(f.sizeBytes)}
                  </span>
                  <button
                    onClick={() => void delFile(f.id)}
                    aria-label={t(lang, "admin_delete")}
                    style={{
                      flex: "none",
                      width: 26,
                      height: 26,
                      border: "none",
                      borderRadius: 8,
                      background: "var(--surface-2)",
                      cursor: "pointer",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    <Icon name="trash" color="#ef4444" size={13} />
                  </button>
                </div>
              ))}

              <input
                ref={inputRef}
                type="file"
                accept="application/pdf,audio/*,video/*,image/*,.pdf,.mp3,.mp4,.jpg,.png"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onPick(file);
                }}
              />
              <button
                onClick={() => inputRef.current?.click()}
                disabled={uploading}
                style={{
                  width: "100%",
                  marginTop: 10,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  border: "1px dashed var(--border)",
                  borderRadius: 11,
                  background: "var(--surface-2)",
                  color: "var(--material)",
                  fontWeight: 750,
                  fontSize: 12.5,
                  padding: 11,
                  cursor: uploading ? "default" : "pointer",
                  opacity: uploading ? 0.6 : 1,
                  fontFamily: "inherit",
                }}
              >
                <Icon name="arrowUp" color="var(--material)" size={15} />
                {uploading ? t(lang, "loading") : t(lang, "admin_mat_upload")}
              </button>
              <div
                style={{ fontSize: 10, color: "var(--faint)", marginTop: 6, textAlign: "center" }}
              >
                {t(lang, "admin_mat_upload_note")}
              </div>

              {/* [gibrid] Telegram file_id ro'yxatga olish (katta video) */}
              <button
                onClick={() => setTgOpen((o) => !o)}
                style={{
                  width: "100%",
                  marginTop: 8,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  border: "1px dashed var(--border)",
                  borderRadius: 11,
                  background: "var(--surface-2)",
                  color: "#2AABEE",
                  fontWeight: 750,
                  fontSize: 12.5,
                  padding: 10,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                <Icon name="play" color="#2AABEE" size={14} />
                {t(lang, "admin_tg_add")}
              </button>
              {tgOpen && (
                <div
                  style={{
                    marginTop: 8,
                    padding: 10,
                    border: "1px solid var(--border)",
                    borderRadius: 11,
                    background: "var(--surface-2)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 7,
                  }}
                >
                  <input
                    value={tgFileId}
                    onChange={(e) => setTgFileId(e.target.value)}
                    placeholder={t(lang, "admin_tg_fileid")}
                    style={inp}
                  />
                  <input
                    value={tgName}
                    onChange={(e) => setTgName(e.target.value)}
                    placeholder={t(lang, "admin_f_title")}
                    style={inp}
                  />
                  <div style={{ display: "flex", gap: 7 }}>
                    <select
                      value={tgType}
                      onChange={(e) => setTgType(e.target.value as "video" | "audio" | "image")}
                      style={{ ...inp, flex: 1 }}
                    >
                      <option value="video">video</option>
                      <option value="audio">audio</option>
                      <option value="image">image</option>
                    </select>
                    <select
                      value={tgGate}
                      onChange={(e) => setTgGate(e.target.value as "channel" | "tier")}
                      style={{ ...inp, flex: 2 }}
                    >
                      <option value="channel">{t(lang, "admin_tg_gate_channel")}</option>
                      <option value="tier">{t(lang, "admin_tg_gate_tier")}</option>
                    </select>
                  </div>
                  <button
                    onClick={() => void registerTg()}
                    disabled={tgBusy || !tgFileId.trim() || !tgName.trim()}
                    style={{
                      border: "none",
                      borderRadius: 10,
                      background: "#2AABEE",
                      color: "#fff",
                      fontWeight: 750,
                      fontSize: 12.5,
                      padding: 10,
                      cursor: "pointer",
                      opacity: tgBusy || !tgFileId.trim() || !tgName.trim() ? 0.6 : 1,
                      fontFamily: "inherit",
                    }}
                  >
                    {tgBusy ? t(lang, "loading") : t(lang, "admin_tg_register")}
                  </button>
                  <div style={{ fontSize: 10, color: "var(--faint)", lineHeight: 1.4 }}>
                    {t(lang, "admin_tg_hint")}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const inp: CSSProperties = {
  width: "100%",
  border: "1px solid var(--border)",
  borderRadius: 9,
  background: "var(--surface)",
  color: "var(--text)",
  fontSize: 12.5,
  padding: "9px 10px",
  fontFamily: "inherit",
  boxSizing: "border-box",
};
