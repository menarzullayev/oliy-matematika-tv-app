import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Icon } from "../icons";
import { t, type Lang } from "../i18n";
import { softColor } from "../theme";
import { ADMIN_META, type AdminEntity } from "./Admin";
import {
  getTests,
  getSimulators,
  getCourses,
  getMaterials,
  getLiveTests,
  adminCreateTest,
  adminUpdateTest,
  adminDeleteTest,
  adminCreateSimulator,
  adminUpdateSimulator,
  adminDeleteSimulator,
  adminCreateCourse,
  adminUpdateCourse,
  adminDeleteCourse,
  adminCreateMaterialModule,
  adminUpdateMaterialModule,
  adminDeleteMaterialModule,
  adminCreateLiveTest,
  adminUpdateLiveTest,
  adminDeleteLiveTest,
  adminListUsers,
  adminUpdateUser,
  adminCreateCollection,
  adminUpdateCollection,
  adminDeleteCollection,
  adminListCollections,
  getTestCollection,
  adminGetTestDetail,
  adminListModules,
  adminListAnnouncements,
  adminCreateAnnouncement,
  adminUpdateAnnouncement,
  adminDeleteAnnouncement,
} from "../api";
import { getDraftQuestions, resetDraftQuestions, setDraftModuleId } from "./adminDraft";
import { AdminMaterialContent } from "./AdminMaterialContent";
import { AdminSimContent } from "./AdminSimContent";
import { AdminCourseContent } from "./AdminCourseContent";
import { AdminLiveContent } from "./AdminLiveContent";
import type { AdminModuleRow, StatDef } from "../types";

/**
 * Admin — qo'shish/tahrirlash formasi.
 * REAL backend CRUD'ga ulangan (api/src/admin, materials/live-admin controllerlari):
 *   • tests   — CREATE (savollar bilan) + UPDATE(meta: vaqt/tier/isActive — sarlavha
 *     tarjima-update endpoint yo'qligi sabab CREATE'da belgilanadi, EDIT'da o'zgarmas) + DELETE
 *   • sims    — CREATE + UPDATE(meta) + DELETE
 *   • courses — CREATE + UPDATE(meta) + DELETE
 *   • materials — CREATE(modul) + UPDATE(meta) + DELETE
 *   • live    — CREATE + UPDATE(meta) + DELETE
 *   • users   — CREATE/DELETE YO'Q (Telegram orqali yaratiladi, halol o'chirilmaydi) —
 *     faqat EDIT: rol (FAQAT superadmin), Premium, Bloklash (real backend PATCH /admin/users/:id)
 *
 * EDIT rejimida mavjud element real GET (list) orqali yuklab, forma to'ldiriladi.
 * Savollar test bilan birga (adminDraft store → POST /admin/tests) saqlanadi (CREATE);
 * mavjud testga savol qo'shish/tahrirlash AdminQuestions'da real CRUD orqali.
 */

interface Draft {
  title?: string;
  name?: string;
  desc?: string;
  username?: string;
  cat?: string;
  tier?: string;
  role?: string;
  time?: string;
  lessons?: string;
  files?: string;
  savol?: string;
  ball?: string;
  livetime?: string;
  pub?: boolean;
  collTestIds?: string[];
  isPremium?: boolean;
  isBlocked?: boolean;
  moduleId?: string; // [T30/№16] test qaysi modulga tegishli
  kind?: string; // [T13] test | attestatsiya | sinov | max20
  passScore?: string; // [T16] o'tish chegarasi (%)
  mlNames?: Record<string, string>; // [B8/O2] material modul nomi — til bo'yicha
  mlDescs?: Record<string, string>; // [B8/O2] material modul tavsifi — til bo'yicha
}

const ML_LANGS: Lang[] = ["uz", "ru", "en", "kk"];

const label: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  color: "var(--muted)",
  marginBottom: 6,
};
const field: CSSProperties = {
  width: "100%",
  border: "1px solid var(--border)",
  borderRadius: 12,
  padding: "12px 13px",
  fontSize: 14,
  background: "var(--surface)",
  color: "var(--text)",
  outline: "none",
  fontFamily: "inherit",
};

/** Backend'da UPDATE (PATCH meta) qo'llab-quvvatlanadigan entity'lar. */
const SUPPORTS_UPDATE: AdminEntity[] = [
  "tests",
  "sims",
  "courses",
  "materials",
  "live",
  "collections",
  "announce",
];

export function AdminForm({
  lang,
  entity,
  id,
  currentUserRole,
  onQuestions,
  onCancel,
}: {
  lang: Lang;
  entity: AdminEntity;
  id?: string;
  currentUserRole?: string;
  onQuestions: () => void;
  onCancel: () => void;
}) {
  const m = ADMIN_META[entity];
  const editing = !!id;
  const isUsers = entity === "users";
  const isSuperadmin = currentUserRole === "superadmin";
  const [f, setF] = useState<Draft>({ pub: true, collTestIds: [] });
  const [matLang, setMatLang] = useState<Lang>("uz"); // [B8] material tarjima tabi
  const [simStats, setSimStats] = useState<StatDef[]>([]); // [Y2] simulyator statEffects uchun
  const [toast, setToast] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(editing);
  const [allTests, setAllTests] = useState<{ id: string; title: string }[]>([]);
  // [T30] Test formasida modul tanlagich uchun real modullar
  const [modules, setModules] = useState<AdminModuleRow[]>([]);
  useEffect(() => {
    if (entity !== "tests") return;
    let alive = true;
    void adminListModules()
      .then((rows) => {
        if (alive) setModules(rows.filter((r) => r.isActive));
      })
      .catch(() => {
        /* modul ro'yxati yuklanmadi — tanlagich yashiriladi (halol) */
      });
    return () => {
      alive = false;
    };
  }, [entity]);

  // To'plam (collections) — testlar checklisti uchun barcha real testlar.
  useEffect(() => {
    if (entity !== "collections") return;
    let alive = true;
    void (async () => {
      try {
        const rows = await getTests(lang);
        if (alive) setAllTests(rows.map((r) => ({ id: r.id, title: r.title })));
      } catch {
        /* xato — bo'sh ro'yxat qoladi */
      }
    })();
    return () => {
      alive = false;
    };
  }, [entity, lang]);

  const usersCannotCreate = isUsers && !editing; // foydalanuvchi faqat Telegram orqali yaratiladi
  const canSave = !usersCannotCreate;

  const set = (k: keyof Draft, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));
  const num = (k: keyof Draft, v: string) => set(k, v.replace(/[^0-9]/g, ""));

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2200);
  }

  // ── EDIT: mavjud elementni real GET orqali yuklab forma to'ldirish ──
  useEffect(() => {
    if (!editing) return;
    let alive = true;
    setLoading(true);
    void (async () => {
      try {
        if (entity === "tests") {
          const [x, detail] = await Promise.all([
            getTests(lang).then((rows) => rows.find((r) => r.id === id)),
            adminGetTestDetail(id!, lang).catch(() => null),
          ]);
          if (alive)
            setF((p) => ({
              ...p,
              title: x?.title ?? detail?.title ?? "",
              tier: (detail ?? x)?.isDemo ? "demo" : ((detail ?? x)?.tier ?? "free"),
              time: String((detail ?? x)?.timeLimit || ""),
              moduleId: detail?.moduleId ?? "",
              kind: detail?.kind ?? "test",
              passScore: String(detail?.passScore ?? 60),
              pub: detail?.isActive ?? true,
            }));
        } else if (entity === "sims") {
          const x = (await getSimulators(lang)).find((r) => r.id === id);
          if (x && alive) {
            setF((p) => ({
              ...p,
              name: x.name,
              desc: x.description,
              tier: x.isDemo ? "demo" : x.tier,
            }));
            setSimStats(x.stats ?? []); // [Y2] statEffects muharriri uchun stat kalitlari
          }
        } else if (entity === "courses") {
          const x = (await getCourses(lang)).find((r) => r.id === id);
          if (x && alive)
            setF((p) => ({
              ...p,
              title: x.title,
              desc: x.description,
              cat: x.category,
              tier: x.isDemo ? "demo" : x.tier,
            }));
        } else if (entity === "materials") {
          // [B8/O2] 4 tildagi nom/tavsifni parallel yuklaymiz (ko'p tilli tahrir).
          const perLang = await Promise.all(
            ML_LANGS.map((L) =>
              getMaterials(L)
                .then((rows) => ({ L, row: rows.find((r) => r.id === id) }))
                .catch(() => ({ L, row: undefined })),
            ),
          );
          if (alive) {
            const mlNames: Record<string, string> = {};
            const mlDescs: Record<string, string> = {};
            let base:
              | {
                  name: string;
                  description: string;
                  category: string;
                  isDemo: boolean;
                  tier: string;
                }
              | undefined;
            for (const { L, row } of perLang) {
              if (row) {
                mlNames[L] = row.name;
                mlDescs[L] = row.description;
                if (L === "uz" || !base) base = row;
              }
            }
            setF((p) => ({
              ...p,
              mlNames,
              mlDescs,
              name: base?.name ?? "",
              desc: base?.description ?? "",
              cat: base?.category,
              tier: base?.isDemo ? "demo" : base?.tier,
            }));
          }
        } else if (entity === "live") {
          const x = (await getLiveTests(lang)).find((r) => r.id === id);
          if (x && alive)
            setF((p) => ({
              ...p,
              name: x.name,
              tier: x.isPremium ? "premium" : "free",
              ball: String(x.basePoints || ""),
              livetime: x.perQuestionSeconds ? String(x.perQuestionSeconds) : "",
            }));
        } else if (entity === "collections") {
          const [rows, detail] = await Promise.all([
            adminListCollections(),
            getTestCollection(id!, lang).catch(() => null),
          ]);
          const x = rows.find((r) => r.id === id);
          if (alive) {
            setF((p) => ({
              ...p,
              title: x?.title ?? detail?.title ?? "",
              desc: detail?.description ?? "",
              pub: x?.isActive ?? true,
              collTestIds: detail?.tests.map((t2) => t2.id) ?? [],
            }));
          }
        } else if (entity === "announce") {
          // [№21] E'lon tahriri
          const rows = await adminListAnnouncements();
          const x = rows.find((r) => r.id === id);
          if (x && alive)
            setF((p) => ({ ...p, title: x.title, desc: x.body ?? "", pub: x.isActive }));
        } else if (isUsers) {
          const { rows } = await adminListUsers({ pageSize: 100 });
          const x = rows.find((r) => r.id === id);
          if (x && alive) {
            setF((p) => ({
              ...p,
              name: x.fullName,
              username: x.username ?? "",
              role: x.role,
              isPremium: x.isPremium,
              isBlocked: x.isBlocked,
            }));
          }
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
  }, [editing, entity, id, lang, isUsers]);

  async function save() {
    if (!canSave || saving) return;
    if (!isUsers) {
      const primary =
        (entity === "tests" ||
        entity === "courses" ||
        entity === "collections" ||
        entity === "announce"
          ? f.title
          : f.name) ?? "";
      if (!editing && !primary.trim()) {
        flash(t(lang, "admin_name_required"));
        return;
      }
    }
    setSaving(true);
    try {
      if (entity === "tests") {
        if (editing) {
          await adminUpdateTest(id!, {
            timeLimit: Number(f.time) || 0,
            tier: f.tier,
            isDemo: f.tier === "demo",
            kind: f.kind || "test",
            moduleId: f.moduleId ? f.moduleId : null,
            passScore: Number(f.passScore) || 60,
            isActive: f.pub,
          });
        } else {
          const questions = getDraftQuestions()
            .filter((q) => q.text.trim() && q.opts.some((o) => o.trim()))
            .map((q, qi) => ({
              order: qi + 1,
              translations: [
                { lang: "uz", content: q.text.trim(), explanation: (q.exp || "").trim() || null },
              ],
              options: q.opts.map((o, oi) => ({
                order: oi + 1,
                isCorrect: oi === q.correct,
                translations: [{ lang: "uz", text: o.trim() }],
              })),
            }));
          await adminCreateTest({
            timeLimit: Number(f.time) || 0,
            tier: f.tier || "free",
            isDemo: f.tier === "demo",
            kind: f.kind || "test",
            moduleId: f.moduleId ? f.moduleId : null,
            passScore: Number(f.passScore) || 60,
            translations: [{ lang: "uz", title: f.title!.trim() }],
            questions,
          });
          resetDraftQuestions();
        }
      } else if (entity === "sims") {
        if (editing) {
          await adminUpdateSimulator(id!, {
            tier: f.tier,
            isDemo: f.tier === "demo",
            isActive: f.pub,
          });
        } else {
          await adminCreateSimulator({
            tier: f.tier || "free",
            isDemo: f.tier === "demo",
            translations: [
              { lang: "uz", name: f.name!.trim(), description: (f.desc || "").trim() },
            ],
            situations: [],
          });
        }
      } else if (entity === "courses") {
        if (editing) {
          await adminUpdateCourse(id!, { category: f.cat, tier: f.tier, isActive: f.pub });
        } else {
          await adminCreateCourse({
            category: f.cat || "school",
            tier: f.tier || "free",
            translations: [
              { lang: "uz", title: f.title!.trim(), description: (f.desc || "").trim() },
            ],
            lessons: [],
          });
        }
      } else if (entity === "materials") {
        // [B8/O2] Barcha to'ldirilgan tillar (nom bor bo'lsa) yuboriladi.
        const mlTranslations = ML_LANGS.filter((L) => (f.mlNames?.[L] || "").trim()).map((L) => ({
          lang: L,
          name: (f.mlNames?.[L] || "").trim(),
          description: (f.mlDescs?.[L] || "").trim(),
        }));
        if (editing) {
          await adminUpdateMaterialModule(id!, {
            category: f.cat,
            tier: f.tier,
            isActive: f.pub,
            translations: mlTranslations,
          });
        } else {
          await adminCreateMaterialModule({
            category: f.cat || "school",
            tier: f.tier || "free",
            translations: mlTranslations.length
              ? mlTranslations
              : [{ lang: "uz", name: f.name!.trim(), description: (f.desc || "").trim() }],
            topics: [],
          });
        }
      } else if (entity === "live") {
        const perQ = f.livetime?.trim() ? Number(f.livetime) : null;
        if (editing) {
          await adminUpdateLiveTest(id!, {
            tier: f.tier,
            isPremium: f.tier === "premium",
            basePoints: Number(f.ball) || undefined,
            perQuestionSeconds: perQ,
            isActive: f.pub,
          });
        } else {
          await adminCreateLiveTest({
            tier: f.tier || "free",
            isPremium: f.tier === "premium",
            basePoints: Number(f.ball) || 100,
            perQuestionSeconds: perQ ?? undefined,
            translations: [{ lang: "uz", name: f.name!.trim() }],
            questionIds: [],
          });
        }
      } else if (entity === "collections") {
        if (editing) {
          await adminUpdateCollection(id!, { isActive: f.pub, testIds: f.collTestIds ?? [] });
        } else {
          await adminCreateCollection({
            translations: [
              { lang: "uz", title: f.title!.trim(), description: (f.desc || "").trim() },
            ],
            testIds: f.collTestIds ?? [],
          });
        }
      } else if (entity === "announce") {
        if (editing) {
          await adminUpdateAnnouncement(id!, {
            isActive: f.pub,
            translations: [
              { lang: "uz", title: (f.title || "").trim(), body: (f.desc || "").trim() || null },
            ],
          });
        } else {
          await adminCreateAnnouncement({
            isActive: f.pub,
            translations: [
              { lang: "uz", title: f.title!.trim(), body: (f.desc || "").trim() || null },
            ],
          });
        }
      } else if (isUsers && editing) {
        await adminUpdateUser(id!, {
          role: isSuperadmin ? f.role : undefined,
          isPremium: f.isPremium,
          isBlocked: f.isBlocked,
        });
      }
      onCancel(); // ro'yxatga qaytish (qayta yuklanadi)
    } catch {
      /* xato toast api.ts orqali chiqadi */
    } finally {
      setSaving(false);
    }
  }

  async function del() {
    if (!id || saving || isUsers) return; // users — halol o'chirilmaydi (bloklash bor)
    if (typeof window !== "undefined" && !window.confirm(t(lang, "admin_delete_confirm"))) return;
    setSaving(true);
    try {
      if (entity === "tests") await adminDeleteTest(id);
      else if (entity === "sims") await adminDeleteSimulator(id);
      else if (entity === "courses") await adminDeleteCourse(id);
      else if (entity === "materials") await adminDeleteMaterialModule(id);
      else if (entity === "live") await adminDeleteLiveTest(id);
      else if (entity === "collections") await adminDeleteCollection(id);
      else if (entity === "announce") await adminDeleteAnnouncement(id);
      onCancel();
    } catch {
      /* xato toast api.ts orqali */
    } finally {
      setSaving(false);
    }
  }

  // [B6/O4] Kanonik kategoriya: school/kindergarten (jonli DB + seed bilan mos).
  const catOpts = [
    { k: "school", l: t(lang, "admin_cat_school") },
    { k: "kindergarten", l: t(lang, "admin_cat_kindergarten") },
  ];
  const tierOpts =
    entity === "live"
      ? [
          { k: "free", l: "Bepul" },
          { k: "premium", l: "Premium" },
        ]
      : [
          { k: "demo", l: "Demo" },
          { k: "standart", l: "Standart" },
          { k: "pro", l: "Pro" },
        ];
  const roleOpts = [
    { k: "user", l: t(lang, "role_user") },
    { k: "admin", l: t(lang, "role_admin") },
    { k: "superadmin", l: t(lang, "role_superadmin") },
  ];

  const Seg = ({
    opts,
    cur,
    onPick,
    disabled,
  }: {
    opts: { k: string; l: string }[];
    cur?: string;
    onPick: (k: string) => void;
    disabled?: boolean;
  }) => (
    <div style={{ display: "flex", gap: 7, opacity: disabled ? 0.5 : 1 }}>
      {opts.map((o) => {
        const active = cur === o.k;
        return (
          <button
            key={o.k}
            onClick={() => !disabled && onPick(o.k)}
            disabled={disabled}
            style={{
              flex: 1,
              border: "none",
              borderRadius: 10,
              padding: "10px 6px",
              fontSize: 12.5,
              fontWeight: 750,
              cursor: disabled ? "default" : "pointer",
              fontFamily: "inherit",
              transition: ".15s",
              background: active ? m.color : "var(--surface-2)",
              color: active ? "#fff" : "var(--muted)",
              boxShadow: active ? `0 4px 12px ${softColor(m.color, 0.34)}` : "none",
            }}
          >
            {o.l}
          </button>
        );
      })}
    </div>
  );

  const Toggle = ({
    on,
    onClick,
    titleKey,
    subKey,
  }: {
    on: boolean;
    onClick: () => void;
    titleKey: string;
    subKey: string;
  }) => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        border: "1px solid var(--border)",
        borderRadius: 14,
        background: "var(--surface)",
        padding: 14,
        boxShadow: "var(--shadow)",
        marginBottom: 12,
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 750, color: "var(--text)" }}>
          {t(lang, titleKey)}
        </div>
        <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>{t(lang, subKey)}</div>
      </div>
      <button
        onClick={onClick}
        style={{
          width: 46,
          height: 27,
          borderRadius: 999,
          flex: "none",
          position: "relative",
          transition: ".2s",
          cursor: "pointer",
          background: on ? m.color : "var(--surface-2)",
          border: `1px solid ${on ? m.color : "var(--border)"}`,
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 2,
            left: on ? 21 : 2,
            width: 21,
            height: 21,
            borderRadius: "50%",
            background: "#fff",
            transition: ".2s",
            boxShadow: "0 2px 5px rgba(0,0,0,.25)",
          }}
        />
      </button>
    </div>
  );

  const showCat = entity === "tests" || entity === "materials" || entity === "courses";
  const showPub = editing && SUPPORTS_UPDATE.includes(entity); // publish (isActive) faqat UPDATE mavjud entity'да
  const showQuestions = entity === "tests"; // savollar CREATE'да draft, EDIT'da real CRUD (AdminQuestions)
  const showTitleField = !isUsers && (entity !== "tests" || !editing); // test sarlavhasi EDIT'da o'zgarmas (backend qo'llamaydi)

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "8px 16px 96px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 15 }}>
        <span
          style={{
            width: 38,
            height: 38,
            flex: "none",
            borderRadius: 11,
            background: softColor(m.color, 0.13),
            display: "grid",
            placeItems: "center",
          }}
        >
          <Icon name={m.icon} color={m.color} size={20} />
        </span>
        <div style={{ fontSize: 17, fontWeight: 850, color: "var(--text)" }}>
          {editing
            ? t(lang, "admin_form_edit")
            : `${t(lang, "admin_form_new")} ${t(lang, m.singularKey)}`}
        </div>
      </div>

      {/* halol ogohlantirishlar — faqat backend cheklovi bo'lgan holatlarда */}
      {usersCannotCreate && (
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 9,
            background: softColor("#f59e0b", 0.12),
            border: `1px solid ${softColor("#f59e0b", 0.3)}`,
            borderRadius: 13,
            padding: "12px 13px",
            marginBottom: 14,
          }}
        >
          <Icon name="alert" color="#f59e0b" size={17} />
          <span style={{ fontSize: 12, color: "var(--text)", lineHeight: 1.4 }}>
            {t(lang, "admin_users_no_create")}
          </span>
        </div>
      )}
      {entity === "tests" && editing && (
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
            {t(lang, "admin_test_title_locked")}
          </span>
        </div>
      )}

      {loading ? (
        <div
          style={{ textAlign: "center", padding: "40px 20px", color: "var(--faint)", fontSize: 13 }}
        >
          {t(lang, "loading")}
        </div>
      ) : (
        <>
          {/* entity fields */}
          {isUsers && (
            <>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_title")}</div>
                <input value={f.name || ""} disabled style={{ ...field, opacity: 0.65 }} />
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_username")}</div>
                <input value={f.username || ""} disabled style={{ ...field, opacity: 0.65 }} />
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>
                  {t(lang, "admin_f_role")}{" "}
                  {!isSuperadmin && `(${t(lang, "admin_role_superadmin_only")})`}
                </div>
                <Seg
                  opts={roleOpts}
                  cur={f.role}
                  onPick={(k) => set("role", k)}
                  disabled={!isSuperadmin}
                />
              </div>
              <Toggle
                on={!!f.isPremium}
                onClick={() => set("isPremium", !f.isPremium)}
                titleKey="admin_u_premium"
                subKey="admin_u_premium_sub"
              />
              <Toggle
                on={!!f.isBlocked}
                onClick={() => set("isBlocked", !f.isBlocked)}
                titleKey="admin_u_blocked"
                subKey="admin_u_blocked_sub"
              />
            </>
          )}
          {entity === "announce" && (
            <>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_title")}</div>
                <input
                  value={f.title || ""}
                  onChange={(e) => set("title", e.target.value)}
                  placeholder={t(lang, "admin_ph_ann")}
                  style={field}
                />
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_desc")}</div>
                <input
                  value={f.desc || ""}
                  onChange={(e) => set("desc", e.target.value)}
                  placeholder={t(lang, "admin_ph_ann_body")}
                  style={field}
                />
              </div>
            </>
          )}
          {showTitleField && entity === "tests" && (
            <div style={{ marginBottom: 13 }}>
              <div style={label}>{t(lang, "admin_f_title")}</div>
              <input
                value={f.title || ""}
                onChange={(e) => set("title", e.target.value)}
                placeholder={t(lang, "admin_ph_test")}
                style={field}
              />
            </div>
          )}
          {entity === "sims" && (
            <>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_title")}</div>
                <input
                  value={f.name || ""}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder={t(lang, "admin_ph_sim")}
                  style={field}
                />
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_desc")}</div>
                <input
                  value={f.desc || ""}
                  onChange={(e) => set("desc", e.target.value)}
                  placeholder={t(lang, "admin_ph_desc")}
                  style={field}
                />
              </div>
            </>
          )}
          {entity === "courses" && (
            <>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_title")}</div>
                <input
                  value={f.title || ""}
                  onChange={(e) => set("title", e.target.value)}
                  placeholder={t(lang, "admin_ph_module")}
                  style={field}
                />
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_desc")}</div>
                <input
                  value={f.desc || ""}
                  onChange={(e) => set("desc", e.target.value)}
                  placeholder={t(lang, "admin_ph_desc")}
                  style={field}
                />
              </div>
            </>
          )}
          {entity === "materials" && (
            <>
              {/* [B8/O2] Til-tab: nom/tavsif uz/ru/en/kk da alohida yoziladi */}
              <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                {ML_LANGS.map((L) => {
                  const active = matLang === L;
                  const filled = !!(f.mlNames?.[L] || "").trim();
                  return (
                    <button
                      key={L}
                      onClick={() => setMatLang(L)}
                      style={{
                        flex: 1,
                        border: "none",
                        borderRadius: 9,
                        padding: "8px 4px",
                        fontSize: 12,
                        fontWeight: 800,
                        cursor: "pointer",
                        fontFamily: "inherit",
                        background: active ? m.color : "var(--surface-2)",
                        color: active ? "#fff" : "var(--muted)",
                      }}
                    >
                      {L.toUpperCase()}
                      {filled ? " ✓" : ""}
                    </button>
                  );
                })}
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>
                  {t(lang, "admin_f_title")} ({matLang.toUpperCase()})
                </div>
                <input
                  value={f.mlNames?.[matLang] ?? (matLang === "uz" ? (f.name ?? "") : "")}
                  onChange={(e) => {
                    const v = e.target.value;
                    setF((p) => ({
                      ...p,
                      mlNames: { ...(p.mlNames ?? {}), [matLang]: v },
                      ...(matLang === "uz" ? { name: v } : {}),
                    }));
                  }}
                  placeholder={t(lang, "admin_ph_material")}
                  style={field}
                />
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>
                  {t(lang, "admin_f_desc")} ({matLang.toUpperCase()})
                </div>
                <input
                  value={f.mlDescs?.[matLang] ?? (matLang === "uz" ? (f.desc ?? "") : "")}
                  onChange={(e) => {
                    const v = e.target.value;
                    setF((p) => ({
                      ...p,
                      mlDescs: { ...(p.mlDescs ?? {}), [matLang]: v },
                      ...(matLang === "uz" ? { desc: v } : {}),
                    }));
                  }}
                  placeholder={t(lang, "admin_ph_desc")}
                  style={field}
                />
              </div>
            </>
          )}
          {entity === "live" && (
            <>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_title")}</div>
                <input
                  value={f.name || ""}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder={t(lang, "admin_ph_live")}
                  style={field}
                />
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_ball")}</div>
                <input
                  value={f.ball || ""}
                  onChange={(e) => num("ball", e.target.value)}
                  inputMode="numeric"
                  style={field}
                />
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_perq")}</div>
                <input
                  value={f.livetime || ""}
                  onChange={(e) => num("livetime", e.target.value)}
                  inputMode="numeric"
                  style={field}
                />
              </div>
            </>
          )}
          {entity === "collections" && (
            <>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_title")}</div>
                <input
                  value={f.title || ""}
                  onChange={(e) => set("title", e.target.value)}
                  placeholder={t(lang, "admin_ph_module")}
                  style={field}
                />
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_desc")}</div>
                <input
                  value={f.desc || ""}
                  onChange={(e) => set("desc", e.target.value)}
                  placeholder={t(lang, "admin_ph_desc")}
                  style={field}
                />
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_coll_pick_tests")}</div>
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 12,
                    background: "var(--surface)",
                    maxHeight: 260,
                    overflowY: "auto",
                  }}
                >
                  {allTests.length === 0 && (
                    <div
                      style={{
                        padding: 14,
                        fontSize: 12.5,
                        color: "var(--faint)",
                        textAlign: "center",
                      }}
                    >
                      {t(lang, "no_tests")}
                    </div>
                  )}
                  {allTests.map((tst) => {
                    const checked = (f.collTestIds ?? []).includes(tst.id);
                    return (
                      <label
                        key={tst.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: "10px 12px",
                          borderBottom: "1px solid var(--border)",
                          cursor: "pointer",
                          fontSize: 13,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setF((p) => {
                              const cur = p.collTestIds ?? [];
                              return {
                                ...p,
                                collTestIds: checked
                                  ? cur.filter((x) => x !== tst.id)
                                  : [...cur, tst.id],
                              };
                            })
                          }
                        />
                        <span style={{ flex: 1, minWidth: 0, color: "var(--text)" }}>
                          {tst.title}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {showCat && (
            <div style={{ marginBottom: 13 }}>
              <div style={label}>{t(lang, "admin_f_cat")}</div>
              <Seg opts={catOpts} cur={f.cat} onPick={(k) => set("cat", k)} />
            </div>
          )}

          {entity === "tests" && (
            <div style={{ marginBottom: 13 }}>
              <div style={label}>{t(lang, "admin_f_time")}</div>
              <input
                value={f.time || ""}
                onChange={(e) => num("time", e.target.value)}
                inputMode="numeric"
                style={field}
              />
            </div>
          )}

          {/* [T13/T30/T16] Test: modul + tur + o'tish chegarasi */}
          {entity === "tests" && (
            <>
              {modules.length > 0 && (
                <div style={{ marginBottom: 13 }}>
                  <div style={label}>{t(lang, "admin_f_module")}</div>
                  <select
                    value={f.moduleId || ""}
                    onChange={(e) => {
                      set("moduleId", e.target.value);
                      setDraftModuleId(e.target.value || null); // [T17] create oqimida savol mavzulari uchun
                    }}
                    style={{ ...field, appearance: "auto" }}
                  >
                    <option value="">{t(lang, "admin_module_none")}</option>
                    {modules.map((m2) => (
                      <option key={m2.id} value={m2.id}>
                        {m2.name}
                      </option>
                    ))}
                  </select>
                  <div
                    style={{ fontSize: 10.5, color: "var(--faint)", marginTop: 5, lineHeight: 1.4 }}
                  >
                    {t(lang, "admin_module_hint")}
                  </div>
                </div>
              )}
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_kind")}</div>
                <Seg
                  opts={[
                    { k: "test", l: t(lang, "kind_test") },
                    { k: "attestatsiya", l: t(lang, "kind_attestatsiya") },
                    { k: "sinov", l: t(lang, "kind_sinov") },
                    { k: "max20", l: t(lang, "kind_max20") },
                  ]}
                  cur={f.kind || "test"}
                  onPick={(k) => set("kind", k)}
                />
                <div
                  style={{ fontSize: 10.5, color: "var(--faint)", marginTop: 5, lineHeight: 1.4 }}
                >
                  {t(lang, "admin_kind_hint")}
                </div>
              </div>
              <div style={{ marginBottom: 13 }}>
                <div style={label}>{t(lang, "admin_f_pass")}</div>
                <input
                  value={f.passScore ?? "60"}
                  onChange={(e) => num("passScore", e.target.value)}
                  inputMode="numeric"
                  style={field}
                />
              </div>
            </>
          )}

          {/* tier — to'plamlarда tarif tushunchasi yo'q */}
          {!isUsers && entity !== "collections" && entity !== "announce" && (
            <div style={{ marginBottom: 13 }}>
              <div style={label}>{t(lang, "admin_f_tier")}</div>
              <Seg opts={tierOpts} cur={f.tier} onPick={(k) => set("tier", k)} />
            </div>
          )}

          {/* questions (tests) — CREATE: draft; EDIT: real CRUD (AdminQuestions) */}
          {showQuestions && (
            <button
              onClick={onQuestions}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 12,
                border: "1px solid var(--border)",
                borderRadius: 14,
                background: "var(--surface)",
                padding: 14,
                cursor: "pointer",
                boxShadow: "var(--shadow)",
                marginBottom: 13,
                fontFamily: "inherit",
                textAlign: "left",
              }}
            >
              <span
                style={{
                  width: 36,
                  height: 36,
                  flex: "none",
                  borderRadius: 10,
                  background: softColor(m.color, 0.13),
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Icon name="tests" color={m.color} size={19} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 750, color: "var(--text)" }}>
                  {t(lang, "admin_q_manage")}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
                  {t(lang, "admin_q_builder_hint")}
                </div>
              </div>
              <span style={{ color: "var(--faint)", fontSize: 20 }}>›</span>
            </button>
          )}

          {/* [A3/Y2] Material kontent muharriri — modul saqlangach mavzu+fayl yozish */}
          {entity === "materials" && editing && id && (
            <div style={{ borderTop: "1px solid var(--border)", marginTop: 4, paddingTop: 14 }}>
              <AdminMaterialContent moduleId={id} lang={lang} />
            </div>
          )}

          {/* [Y2] Simulyator situatsiya muharriri — simulyator saqlangach */}
          {entity === "sims" && editing && id && (
            <div style={{ borderTop: "1px solid var(--border)", marginTop: 4, paddingTop: 14 }}>
              <AdminSimContent simulatorId={id} statDefs={simStats} lang={lang} />
            </div>
          )}

          {/* [Y2] Kurs dars muharriri — kurs saqlangach */}
          {entity === "courses" && editing && id && (
            <div style={{ borderTop: "1px solid var(--border)", marginTop: 4, paddingTop: 14 }}>
              <AdminCourseContent courseId={id} lang={lang} />
            </div>
          )}

          {/* [Y2] Live-test savol muharriri — live-test saqlangach */}
          {entity === "live" && editing && id && (
            <div style={{ borderTop: "1px solid var(--border)", marginTop: 4, paddingTop: 14 }}>
              <AdminLiveContent liveTestId={id} lang={lang} />
            </div>
          )}

          {/* publish (isActive) — faqat EDIT + UPDATE mavjud entity */}
          {showPub && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                border: "1px solid var(--border)",
                borderRadius: 14,
                background: "var(--surface)",
                padding: 14,
                boxShadow: "var(--shadow)",
                marginBottom: 16,
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 750, color: "var(--text)" }}>
                  {t(lang, "admin_pub_title")}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
                  {t(lang, "admin_pub_sub")}
                </div>
              </div>
              <button
                onClick={() => set("pub", !f.pub)}
                style={{
                  width: 46,
                  height: 27,
                  borderRadius: 999,
                  flex: "none",
                  position: "relative",
                  transition: ".2s",
                  cursor: "pointer",
                  background: f.pub ? m.color : "var(--surface-2)",
                  border: `1px solid ${f.pub ? m.color : "var(--border)"}`,
                }}
              >
                <span
                  style={{
                    position: "absolute",
                    top: 2,
                    left: f.pub ? 21 : 2,
                    width: 21,
                    height: 21,
                    borderRadius: "50%",
                    background: "#fff",
                    transition: ".2s",
                    boxShadow: "0 2px 5px rgba(0,0,0,.25)",
                  }}
                />
              </button>
            </div>
          )}

          {/* actions */}
          {canSave && (
            <button
              onClick={() => void save()}
              disabled={saving}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                border: "none",
                borderRadius: 14,
                background: "var(--brand)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 15,
                padding: 15,
                cursor: saving ? "default" : "pointer",
                opacity: saving ? 0.65 : 1,
                boxShadow: "0 8px 22px rgba(42,171,238,.3)",
                fontFamily: "inherit",
              }}
            >
              <Icon name="save" color="#fff" size={18} />
              {saving ? t(lang, "loading") : t(lang, "admin_save")}
            </button>
          )}
          <button
            onClick={onCancel}
            style={{
              width: "100%",
              marginTop: 9,
              border: "none",
              borderRadius: 14,
              background: "var(--surface-2)",
              color: "var(--text)",
              fontWeight: 700,
              fontSize: 14,
              padding: 13,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            {t(lang, "admin_cancel")}
          </button>
          {editing && !isUsers && (
            <button
              onClick={() => void del()}
              disabled={saving}
              style={{
                width: "100%",
                marginTop: 9,
                border: "none",
                borderRadius: 14,
                background: "none",
                color: "#ef4444",
                fontWeight: 750,
                fontSize: 13.5,
                padding: 12,
                cursor: saving ? "default" : "pointer",
                fontFamily: "inherit",
              }}
            >
              {t(lang, "admin_delete")}
            </button>
          )}
        </>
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
