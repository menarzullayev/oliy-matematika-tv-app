import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { t, type Lang } from "../i18n";
import { softColor } from "../theme";
import {
  getTests,
  getSimulators,
  getCourses,
  getMaterials,
  getLiveTests,
  adminDeleteTest,
  adminDeleteSimulator,
  adminDeleteCourse,
  adminDeleteMaterialModule,
  adminDeleteLiveTest,
  adminListUsers,
  adminListCollections,
  adminDeleteCollection,
  adminListAnnouncements,
  adminDeleteAnnouncement,
} from "../api";
import { ADMIN_META, tierLabel, tierCol, type AdminEntity } from "./Admin";

/**
 * Admin — kontent ro'yxati.
 * REAL kontent ko'rsatiladi (getTests/getSimulators/getCourses/getMaterials/getLiveTests).
 * O'chirish REAL backend DELETE endpoint'lariga ulangan (admin/*, materials/live-admin).
 * `users` — REAL ro'yxat (GET /admin/users). Yaratish/o'chirish YO'Q (Telegram orqali
 * yaratiladi, halol o'chirilmaydi — bloklash AdminForm'da); faqat "tahrirlash" (pensil).
 * Edit → admin-form; Yangi → admin-form (users'да yashirin).
 */

interface Row {
  id: string;
  title: string;
  meta: string;
  tier: string;
}

export function AdminList({
  lang,
  entity,
  onNew,
  onEdit,
}: {
  lang: Lang;
  entity: AdminEntity;
  onNew: () => void;
  onEdit: (id: string) => void;
}) {
  const m = ADMIN_META[entity];
  const [rows, setRows] = useState<Row[] | null>(null);
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    let live = true;
    setRows(null);
    void (async () => {
      let r: Row[] = [];
      try {
        if (entity === "tests") {
          const items = await getTests(lang);
          r = items.map((x) => ({
            id: x.id,
            title: x.title,
            meta: `${x.questionCount} ${t(lang, "admin_word_questions")} · ${x.timeLimit} ${t(lang, "admin_word_min")}`,
            tier: x.tier,
          }));
        } else if (entity === "sims") {
          // [psycho] Admin ikkala mode'ni ko'radi (public getSimulators default sim'ga filtrlaydi).
          const [sims, psychos] = await Promise.all([
            getSimulators(lang, "sim"),
            getSimulators(lang, "psycho"),
          ]);
          r = [...sims, ...psychos].map((x) => ({
            id: x.id,
            title: (x.mode === "psycho" ? "🧭 " : "") + x.name,
            meta:
              x.mode === "psycho"
                ? `${x.situationCount} ${t(lang, "admin_word_situations")} · ${x.archetypesCount ?? 0} ${t(lang, "psycho_archetypes_word")}`
                : `${x.situationCount} ${t(lang, "admin_word_situations")} · ${x.passPercent}%`,
            tier: x.tier,
          }));
        } else if (entity === "courses") {
          const items = await getCourses(lang);
          r = items.map((x) => ({
            id: x.id,
            title: x.title,
            meta: `${x.lessonsCount} ${t(lang, "admin_word_lessons")} · ${x.description || ""}`.trim(),
            tier: x.tier,
          }));
        } else if (entity === "materials") {
          const items = await getMaterials(lang);
          r = items.map((x) => ({
            id: x.id,
            title: x.name,
            meta: `${x.filesCount} ${t(lang, "admin_word_files")} · ${x.topicsCount} ${t(lang, "admin_word_topics")}`,
            tier: x.tier,
          }));
        } else if (entity === "live") {
          const items = await getLiveTests(lang);
          r = items.map((x) => ({
            id: x.id,
            title: x.name,
            meta: `${x.scheduledTime ? new Date(x.scheduledTime).toLocaleString() : "—"} · ${x.questionCount} ${t(lang, "admin_word_questions")} · ${x.basePoints} ${t(lang, "admin_word_points")}`,
            tier: x.tier,
          }));
        } else if (entity === "announce") {
          // [№21] E'lonlar ro'yxati (real backend)
          const items = await adminListAnnouncements();
          r = items.map((x) => ({
            id: x.id,
            title: x.title,
            meta: `${x.isActive ? t(lang, "admin_coll_active") : t(lang, "admin_coll_inactive")}${x.body ? " · " + x.body.slice(0, 40) : ""}`,
            tier: "free",
          }));
        } else if (entity === "collections") {
          const items = await adminListCollections();
          r = items.map((x) => ({
            id: x.id,
            title: x.title,
            meta: `${x.testCount} ${t(lang, "savol_count_tests")} · ${x.isActive ? t(lang, "admin_coll_active") : t(lang, "admin_coll_inactive")}`,
            tier: "",
          }));
        } else {
          const { rows: users } = await adminListUsers({ pageSize: 100 });
          r = users.map((x) => ({
            id: x.id,
            title: x.fullName,
            meta: `${x.username ? "@" + x.username : "—"} · ${x.isPremium ? t(lang, "admin_u_premium") : t(lang, "free")}${x.isBlocked ? " · " + t(lang, "admin_u_blocked") : ""}`,
            tier: x.role,
          }));
        }
      } catch {
        r = [];
      }
      if (live) setRows(r);
    })();
    return () => {
      live = false;
    };
  }, [entity, lang]);

  const [busyId, setBusyId] = useState<string | null>(null);

  async function deleteRow(rowId: string) {
    if (busyId) return;
    if (typeof window !== "undefined" && !window.confirm(t(lang, "admin_delete_confirm"))) return;
    setBusyId(rowId);
    try {
      if (entity === "tests") await adminDeleteTest(rowId);
      else if (entity === "sims") await adminDeleteSimulator(rowId);
      else if (entity === "courses") await adminDeleteCourse(rowId);
      else if (entity === "materials") await adminDeleteMaterialModule(rowId);
      else if (entity === "live") await adminDeleteLiveTest(rowId);
      else if (entity === "collections") await adminDeleteCollection(rowId);
      else if (entity === "announce") await adminDeleteAnnouncement(rowId);
      else return; // users — DELETE endpoint yo'q
      setRows((rs) => (rs || []).filter((r) => r.id !== rowId));
      setToast(t(lang, "admin_deleted"));
      setTimeout(() => setToast(""), 2000);
    } catch {
      /* xato toast api.ts orqali chiqadi */
    } finally {
      setBusyId(null);
    }
  }

  const q = query.trim().toLowerCase();
  const filtered = (rows || []).filter(
    (x) => !q || (x.title + " " + x.meta).toLowerCase().includes(q),
  );
  const isUsers = entity === "users"; // yaratish/o'chirish yo'q — faqat tahrirlash

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "8px 16px 96px" }}>
      {/* header */}
      <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 13 }}>
        <span
          style={{
            width: 32,
            height: 32,
            flex: "none",
            borderRadius: 10,
            background: "var(--surface-2)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <Icon name={m.icon} color={m.color} size={17} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 850, color: "var(--text)", lineHeight: 1.1 }}>
            {t(lang, m.labelKey)}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
            {(rows || []).length} {t(lang, "admin_items_count")}
          </div>
        </div>
      </div>

      {/* search */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 9,
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 13,
          padding: "11px 13px",
          marginBottom: 11,
          boxShadow: "var(--shadow)",
        }}
      >
        <Icon name="search" color="var(--faint)" size={17} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(lang, "admin_search_ph")}
          style={{
            flex: 1,
            border: "none",
            outline: "none",
            background: "transparent",
            fontSize: 13.5,
            color: "var(--text)",
            fontFamily: "inherit",
          }}
        />
      </div>

      {/* new — users'да yashirin (Telegram orqali yaratiladi) */}
      {!isUsers && (
        <button
          onClick={onNew}
          style={{
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            border: "none",
            borderRadius: 13,
            background: "var(--brand)",
            color: "#fff",
            fontWeight: 800,
            fontSize: 14,
            padding: 13,
            cursor: "pointer",
            boxShadow: "0 8px 20px rgba(42,171,238,.28)",
            marginBottom: 14,
            fontFamily: "inherit",
          }}
        >
          <Icon name="plus" color="#fff" size={18} />
          {t(lang, "admin_new")}
        </button>
      )}

      {/* rows */}
      {rows === null ? (
        <div
          style={{ textAlign: "center", padding: "40px 20px", color: "var(--faint)", fontSize: 13 }}
        >
          {t(lang, "loading")}
        </div>
      ) : filtered.length === 0 ? (
        <div
          style={{ textAlign: "center", padding: "40px 20px", color: "var(--faint)", fontSize: 13 }}
        >
          {q ? t(lang, "admin_not_found") : t(lang, "admin_empty")}
        </div>
      ) : (
        filtered.map((r) => (
          <div
            key={r.id}
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 15,
              padding: "12px 13px",
              marginBottom: 9,
              boxShadow: "var(--shadow)",
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", gap: 11 }}>
              <span
                style={{
                  width: 36,
                  height: 36,
                  flex: "none",
                  borderRadius: 10,
                  background: softColor(m.color, 0.12),
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon name={m.icon} color={m.color} size={18} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 13.5,
                    fontWeight: 750,
                    color: "var(--text)",
                    lineHeight: 1.25,
                  }}
                >
                  {r.title}
                </div>
                <div
                  style={{ fontSize: 11, color: "var(--muted)", marginTop: 3, lineHeight: 1.35 }}
                >
                  {r.meta}
                </div>
              </div>
              {r.tier && (
                <span
                  style={{
                    flex: "none",
                    fontSize: 10,
                    fontWeight: 800,
                    padding: "3px 8px",
                    borderRadius: 999,
                    background: softColor(tierCol(r.tier), 0.14),
                    color: tierCol(r.tier),
                  }}
                >
                  {tierLabel(r.tier)}
                </span>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 11 }}>
              <div style={{ flex: 1 }} />
              <button
                onClick={() => onEdit(r.id)}
                style={{
                  width: 34,
                  height: 34,
                  border: "1px solid var(--border)",
                  borderRadius: 9,
                  background: "var(--surface-2)",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                }}
              >
                <Icon name="pencil" color="var(--muted)" size={16} />
              </button>
              {!isUsers && (
                <button
                  onClick={() => void deleteRow(r.id)}
                  disabled={busyId === r.id}
                  style={{
                    width: 34,
                    height: 34,
                    border: `1px solid ${softColor(m.color, 0.12)}`,
                    borderRadius: 9,
                    background: "var(--surface-2)",
                    display: "grid",
                    placeItems: "center",
                    cursor: busyId === r.id ? "default" : "pointer",
                    opacity: busyId === r.id ? 0.5 : 1,
                  }}
                >
                  <Icon name="trash" color="#ef4444" size={16} />
                </button>
              )}
            </div>
          </div>
        ))
      )}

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
