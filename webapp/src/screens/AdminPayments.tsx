import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../icons";
import { t, type Lang } from "../i18n";
import { fmt, softColor } from "../theme";
import { getAdminPaymentRequests, getAdminReceipt, reviewAdminPaymentRequest } from "../api";
import type { AdminPaymentRequest } from "../types";

/**
 * Admin — to'lov navbati. Spec `vals_admin_payments` + template (2338-2373) 1:1.
 * TO'LIQ REAL: barcha statuslar getAdminPaymentRequests(status) bilan olinadi,
 * filter tab'lar (kutilmoqda/tasdiqlangan/rad etilgan/barchasi) real hisob bilan,
 * tasdiqlash/rad etish reviewAdminPaymentRequest orqali → refetch, jonli daromad
 * = tasdiqlangan summalar yig'indisi, chek (hasReceipt) bosilsa rasm bo'lib ochiladi.
 */

type Filter = "pending" | "approved" | "rejected" | "all";
const FILTERS: Filter[] = ["pending", "approved", "rejected", "all"];

function initials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("");
}

export function AdminPayments({ lang }: { lang: Lang }) {
  const [items, setItems] = useState<AdminPaymentRequest[]>([]);
  const [filter, setFilter] = useState<Filter>("pending");
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null); // blob URL
  useEffect(() => {
    if (receipt) return () => URL.revokeObjectURL(receipt);
  }, [receipt]);

  const load = useCallback(async () => {
    const [p, a, r] = await Promise.all([
      getAdminPaymentRequests("pending").catch(() => [] as AdminPaymentRequest[]),
      getAdminPaymentRequests("approved").catch(() => [] as AdminPaymentRequest[]),
      getAdminPaymentRequests("rejected").catch(() => [] as AdminPaymentRequest[]),
    ]);
    // Dedupe by id (status bo'yicha ustunlik: real status maydonini saqlab qolamiz)
    const map = new Map<string, AdminPaymentRequest>();
    [...p, ...a, ...r].forEach((x) => map.set(x.id, x));
    setItems([...map.values()]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function review(id: string, status: "approved" | "rejected") {
    setBusy(id);
    try {
      await reviewAdminPaymentRequest(id, status);
      setToast(t(lang, status === "approved" ? "admin_approved_ok" : "admin_rejected_ok"));
      setTimeout(() => setToast(""), 1600);
      await load();
    } catch (e) {
      setToast((e as Error).message);
      setTimeout(() => setToast(""), 2500);
    } finally {
      setBusy(null);
    }
  }

  async function openReceipt(id: string) {
    setBusy(id);
    try {
      setReceipt(URL.createObjectURL(await getAdminReceipt(id)));
    } catch {
      /* api.ts xatoni o'zi ko'rsatadi */
    } finally {
      setBusy(null);
    }
  }

  function receiptNotImage() {
    setReceipt(null);
    setToast(t(lang, "admin_receipt_bad"));
    setTimeout(() => setToast(""), 2500);
  }

  const counts = {
    all: items.length,
    pending: items.filter((r) => r.status === "pending").length,
    approved: items.filter((r) => r.status === "approved").length,
    rejected: items.filter((r) => r.status === "rejected").length,
  };
  const rows = items.filter((r) => filter === "all" || r.status === filter);
  const approvedSum = items
    .filter((r) => r.status === "approved")
    .reduce((a, r) => a + r.amount, 0);

  const filterLabel: Record<Filter, string> = {
    pending: t(lang, "admin_pending"),
    approved: t(lang, "admin_f_approved"),
    rejected: t(lang, "admin_f_rejected"),
    all: t(lang, "admin_f_all"),
  };
  const statusMeta = (st: string) =>
    st === "approved"
      ? { label: t(lang, "admin_st_approved"), col: "#16a34a", bg: softColor("#22c55e", 0.13) }
      : st === "rejected"
        ? { label: t(lang, "admin_st_rejected"), col: "#ef4444", bg: softColor("#ef4444", 0.13) }
        : { label: t(lang, "admin_st_pending"), col: "#f59e0b", bg: softColor("#f59e0b", 0.14) };

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "8px 16px 96px" }}>
      {/* revenue hero */}
      <div
        style={{
          background: "linear-gradient(135deg,#0ea5e9,#2AABEE)",
          borderRadius: 16,
          padding: "15px 16px",
          color: "#fff",
          boxShadow: "0 10px 24px rgba(14,165,233,.3)",
          marginBottom: 13,
        }}
      >
        <div
          style={{
            fontSize: 11,
            fontWeight: 650,
            opacity: 0.9,
            letterSpacing: ".03em",
            textTransform: "uppercase",
          }}
        >
          {t(lang, "admin_revenue_label")}
        </div>
        <div style={{ fontSize: 24, fontWeight: 850, marginTop: 4 }}>
          {fmt(approvedSum)} {t(lang, "sum_currency")}
        </div>
        <div style={{ fontSize: 11.5, opacity: 0.9, marginTop: 3 }}>
          {counts.pending} {t(lang, "admin_pend_waiting")}
        </div>
      </div>

      {/* filters */}
      <div
        className="noscroll"
        style={{ display: "flex", gap: 7, overflowX: "auto", paddingBottom: 12 }}
      >
        {FILTERS.map((k) => {
          const active = filter === k;
          return (
            <button
              key={k}
              onClick={() => setFilter(k)}
              style={{
                flex: "none",
                border: "none",
                borderRadius: 999,
                padding: "8px 14px",
                fontSize: 12,
                fontWeight: 750,
                cursor: "pointer",
                fontFamily: "inherit",
                transition: ".15s",
                background: active ? "var(--brand)" : "var(--surface-2)",
                color: active ? "#fff" : "var(--muted)",
                boxShadow: active ? "0 4px 12px rgba(42,171,238,.3)" : "none",
              }}
            >
              {filterLabel[k]} · {counts[k]}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div
          style={{ textAlign: "center", padding: "36px 20px", color: "var(--faint)", fontSize: 13 }}
        >
          {t(lang, "loading")}
        </div>
      ) : rows.length === 0 ? (
        <div
          style={{ textAlign: "center", padding: "36px 20px", color: "var(--faint)", fontSize: 13 }}
        >
          {t(lang, "admin_pay_empty")}
        </div>
      ) : (
        rows.map((r) => {
          const sm = statusMeta(r.status);
          const isPending = r.status === "pending";
          return (
            <div
              key={r.id}
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 15,
                padding: 13,
                marginBottom: 9,
                boxShadow: "var(--shadow)",
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", gap: 11 }}>
                <span
                  style={{
                    width: 38,
                    height: 38,
                    flex: "none",
                    borderRadius: 11,
                    background: "var(--surface-2)",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 13,
                    fontWeight: 800,
                    color: "var(--muted)",
                  }}
                >
                  {initials(r.userName)}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: 750,
                      color: "var(--text)",
                      lineHeight: 1.2,
                    }}
                  >
                    {r.userName}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--faint)", marginTop: 2 }}>
                    {r.username ? `@${r.username}` : "—"} ·{" "}
                    {new Date(r.createdAt).toLocaleDateString()}
                  </div>
                </div>
                <div style={{ textAlign: "right", flex: "none" }}>
                  <div style={{ fontSize: 13.5, fontWeight: 850, color: "var(--text)" }}>
                    {fmt(r.amount)} {t(lang, "sum_currency")}
                  </div>
                  <div style={{ fontSize: 10, color: "var(--muted)", fontWeight: 700 }}>
                    {r.tier}
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 11 }}>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    padding: "4px 9px",
                    borderRadius: 999,
                    background: sm.bg,
                    color: sm.col,
                  }}
                >
                  {sm.label}
                </span>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 10.5,
                    color: "var(--muted)",
                    fontWeight: 650,
                  }}
                >
                  <Icon name="doc" color="var(--muted)" size={13} />
                  {r.hasReceipt ? (
                    <button
                      onClick={() => openReceipt(r.id)}
                      disabled={busy === r.id}
                      style={{
                        border: "none",
                        background: "none",
                        padding: "6px 0",
                        font: "inherit",
                        color: "var(--brand)",
                        textDecoration: "underline",
                        cursor: "pointer",
                      }}
                    >
                      {t(lang, "admin_receipt_open")}
                    </button>
                  ) : (
                    t(lang, "admin_receipt_no")
                  )}
                </span>
              </div>
              {isPending && (
                <div style={{ display: "flex", gap: 8, marginTop: 11 }}>
                  <button
                    onClick={() => review(r.id, "approved")}
                    disabled={busy === r.id}
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      border: "none",
                      borderRadius: 11,
                      background: "var(--green)",
                      color: "#fff",
                      fontWeight: 750,
                      fontSize: 12.5,
                      padding: 10,
                      cursor: "pointer",
                      fontFamily: "inherit",
                      opacity: busy === r.id ? 0.6 : 1,
                    }}
                  >
                    <Icon name="check" color="#fff" size={15} />
                    {t(lang, "admin_approve")}
                  </button>
                  <button
                    onClick={() => review(r.id, "rejected")}
                    disabled={busy === r.id}
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      border: "none",
                      borderRadius: 11,
                      background: "var(--wrong-bg)",
                      color: "#ef4444",
                      fontWeight: 750,
                      fontSize: 12.5,
                      padding: 10,
                      cursor: "pointer",
                      fontFamily: "inherit",
                      opacity: busy === r.id ? 0.6 : 1,
                    }}
                  >
                    <Icon name="xCircle" color="#ef4444" size={15} />
                    {t(lang, "admin_reject")}
                  </button>
                </div>
              )}
            </div>
          );
        })
      )}

      {/* body'ga chiqariladi: aks holda sarlavha va pastki menyu chekning chetini yopadi */}
      {receipt &&
        createPortal(
          <button
            autoFocus
            aria-label={t(lang, "admin_receipt_close")}
            onClick={() => setReceipt(null)}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 40,
              width: "100%",
              border: "none",
              padding: 12,
              background: "rgba(0,0,0,.88)",
              cursor: "zoom-out",
            }}
          >
            <img
              src={receipt}
              alt={t(lang, "admin_receipt")}
              onError={receiptNotImage}
              style={{ width: "100%", height: "100%", objectFit: "contain" }}
            />
          </button>,
          document.body,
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
