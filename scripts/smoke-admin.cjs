// M1 admin CRUD — E2E smoke (superadmin create + RBAC 403 for user)
const crypto = require("crypto");
const token = process.env.BOT_TOKEN;
const B = process.env.API_BASE || "http://127.0.0.1:8010/api/v1";

function initData(id, name) {
  const p = new URLSearchParams();
  p.set("user", JSON.stringify({ id, first_name: name, language_code: "uz" }));
  p.set("auth_date", String(Math.floor(Date.now() / 1000)));
  p.set("query_id", "AAE");
  const dcs = [...p.entries()]
    .map(([k, v]) => k + "=" + v)
    .sort()
    .join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  p.set("hash", crypto.createHmac("sha256", secret).update(dcs).digest("hex"));
  return p.toString();
}
const j = (r) => r.json();

async function loginAs(id, name) {
  const r = await j(
    await fetch(B + "/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: initData(id, name) }),
    }),
  );
  return { token: r.data.accessToken, role: r.data.user.role };
}

(async () => {
  const admin = await loginAs(8772069529, "Bahrom");
  console.log("ADMIN login role:", admin.role);
  const AH = { Authorization: "Bearer " + admin.token, "Content-Type": "application/json" };
  const created = await j(
    await fetch(B + "/admin/tests", {
      method: "POST",
      headers: AH,
      body: JSON.stringify({
        timeLimit: 5,
        tier: "free",
        isDemo: true,
        translations: [{ lang: "uz", title: "Admin yaratgan test", description: "sinov" }],
        questions: [
          {
            translations: [{ lang: "uz", content: "5 x 5 = ?" }],
            options: [
              { isCorrect: false, translations: [{ lang: "uz", text: "20" }] },
              { isCorrect: true, translations: [{ lang: "uz", text: "25" }] },
            ],
          },
        ],
      }),
    }),
  );
  console.log(
    "CREATE ->",
    created.data && created.data.id
      ? "OK id=" + created.data.id.slice(0, 8)
      : JSON.stringify(created),
    "| savol:",
    created.data && created.data.questionCount,
  );
  const adminList = await j(
    await fetch(B + "/admin/tests", { headers: { Authorization: "Bearer " + admin.token } }),
  );
  console.log("ADMIN LIST ->", adminList.data.length, "test");
  const pub = await j(
    await fetch(B + "/tests?lang=uz", { headers: { Authorization: "Bearer " + admin.token } }),
  );
  console.log("PUBLIC LIST ->", pub.data.length, "test (yangi ham ko'rinadi)");
  const usr = await loginAs(555000111, "Oddiy");
  console.log("USER login role:", usr.role);
  const forbidden = await fetch(B + "/admin/tests", {
    headers: { Authorization: "Bearer " + usr.token },
  });
  console.log("USER -> /admin/tests HTTP", forbidden.status, "(403 kutilgan)");
  if (forbidden.status !== 403) process.exit(1);
})().catch((e) => {
  console.error("xato:", e.message);
  process.exit(1);
});
