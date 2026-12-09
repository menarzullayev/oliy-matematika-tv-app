import { useEffect, useState } from "react";
import type { UserDto } from "@malakapro/shared";
import { Icon } from "../icons";
import { t } from "../i18n";
import type { Lang } from "../i18n";
import { softColor } from "../theme";
import type { TestCollectionDetail as TestCollectionDetailType } from "../types";
import { getTestCollection } from "../api";

function isAdmin(user: UserDto | null): boolean {
  return user?.role === "admin" || user?.role === "superadmin";
}

/**
 * Test to'plami detali — real GET /test-collections/:id (halol, backend'da
 * TestCollection modeli mavjud). Immersive full-screen (CourseDetail naqshi).
 */
export function TestCollectionDetail({
  lang,
  user,
  collectionId,
  onStart,
  onBack,
  onGoPremium,
}: {
  lang: Lang;
  user: UserDto | null;
  collectionId: string;
  onStart: (testId: string) => void;
  onBack: () => void;
  /** [T31] locked premium karta → paywall */
  onGoPremium: () => void;
}) {
  const [detail, setDetail] = useState<TestCollectionDetailType | null>(null);
  const [loading, setLoading] = useState(true);
  // [T9] Bo'sh oq ekran o'rniga halol xato + retry
  const [tick, setTick] = useState(0);
  const hasPremium = isAdmin(user) || user?.isPremium === true;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void (async () => {
      try {
        const d = await getTestCollection(collectionId, lang);
        if (alive) setDetail(d);
      } catch {
        if (alive) setDetail(null);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [collectionId, lang, tick]);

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
        <div style={{ maxWidth: 640, margin: "0 auto", padding: "10px 16px 40px" }}>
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
              marginBottom: 14,
            }}
          >
            <Icon name="chevLeft" color="var(--text)" size={21} />
          </button>

          {loading && (
            <div
              style={{
                textAlign: "center",
                padding: "40px 20px",
                color: "var(--faint)",
                fontSize: 13,
              }}
            >
              {t(lang, "loading")}
            </div>
          )}

          {/* [T9] Yuklab bo'lmadi — halol xato + retry */}
          {!loading && !detail && (
            <div style={{ textAlign: "center", padding: "40px 20px" }}>
              <Icon name="xCircle" color="#ef4444" size={30} />
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)", marginTop: 10 }}>
                {t(lang, "err_load")}
              </div>
              <button
                onClick={() => setTick((n) => n + 1)}
                style={{
                  marginTop: 14,
                  border: "none",
                  borderRadius: 12,
                  background: "var(--brand)",
                  color: "#fff",
                  fontWeight: 800,
                  fontSize: 13.5,
                  padding: "11px 22px",
                  cursor: "pointer",
                }}
              >
                {t(lang, "err_retry")}
              </button>
            </div>
          )}

          {!loading && detail && (
            <>
              <div
                style={{
                  background: softColor("#2AABEE", 0.1),
                  border: `1px solid ${softColor("#2AABEE", 0.28)}`,
                  borderRadius: 18,
                  padding: 18,
                  marginBottom: 18,
                }}
              >
                <Icon name="layers" color="var(--brand)" size={26} />
                <div style={{ fontSize: 19, fontWeight: 800, marginTop: 10 }}>{detail.title}</div>
                {detail.description && (
                  <div
                    style={{ fontSize: 13, color: "var(--muted)", marginTop: 6, lineHeight: 1.5 }}
                  >
                    {detail.description}
                  </div>
                )}
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 10 }}>
                  {detail.tests.length} {t(lang, "savol_count_tests")}
                </div>
              </div>

              {detail.tests.length === 0 && (
                <p style={{ opacity: 0.6, textAlign: "center", padding: "24px 0" }}>
                  {t(lang, "no_tests")}
                </p>
              )}

              {detail.tests.map((tst) => {
                const locked = tst.tier !== "free" && !tst.isDemo && !hasPremium;
                return (
                  <button
                    key={tst.id}
                    onClick={() => (locked ? onGoPremium() : onStart(tst.id))}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                      borderRadius: 15,
                      padding: 14,
                      marginBottom: 10,
                      cursor: "pointer",
                      textAlign: "left",
                      boxShadow: "var(--shadow)",
                    }}
                  >
                    <div
                      style={{
                        flex: "none",
                        width: 40,
                        height: 40,
                        borderRadius: 11,
                        background: locked ? "var(--surface-2)" : softColor("#2AABEE", 0.14),
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      <Icon
                        name={locked ? "lock" : "tests"}
                        color={locked ? "var(--faint)" : "#2AABEE"}
                        size={19}
                      />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>
                        {tst.title}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--faint)", marginTop: 4 }}>
                        {tst.questionCount} {t(lang, "savol")}
                        {tst.timeLimit ? ` · ${tst.timeLimit} ${t(lang, "minutes_short")}` : ""}
                      </div>
                    </div>
                    <Icon name="chevRight" color="var(--faint)" size={18} />
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
