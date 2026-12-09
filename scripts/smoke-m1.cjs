// M1 test moduli — E2E smoke (login -> tests -> detail(is_correct yoq) -> attempt -> answer -> finish)
const crypto = require("crypto");
const token = process.env.BOT_TOKEN;
const B = process.env.API_BASE || "http://127.0.0.1:8010/api/v1";

function initData() {
  const p = new URLSearchParams();
  p.set("user", JSON.stringify({ id: 8772069529, first_name: "Bahrom", language_code: "uz" }));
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

(async () => {
  const login = await j(
    await fetch(B + "/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: initData() }),
    }),
  );
  const H = { Authorization: "Bearer " + login.data.accessToken };
  const list = await j(await fetch(B + "/tests?lang=uz", { headers: H }));
  console.log(
    "TESTS  ->",
    list.data.length,
    "ta | 1-chi:",
    list.data[0] && list.data[0].title,
    "| savol:",
    list.data[0] && list.data[0].questionCount,
  );
  const tid = list.data[0].id;
  const det = await j(await fetch(B + "/tests/" + tid + "?lang=uz", { headers: H }));
  const leak = /is_?correct/i.test(JSON.stringify(det));
  console.log(
    "DETAIL ->",
    det.data.questions.length,
    "savol | is_correct leak:",
    leak ? "BOR (XATO!)" : "YOQ (server-only OK)",
  );
  const start = await j(
    await fetch(B + "/attempts/start", {
      method: "POST",
      headers: { ...H, "Content-Type": "application/json" },
      body: JSON.stringify({ testId: tid, lang: "uz" }),
    }),
  );
  const aid = start.data.attemptId;
  for (const q of start.data.questions) {
    const opt = q.options[1];
    const a = await j(
      await fetch(B + "/attempts/" + aid + "/answer", {
        method: "POST",
        headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: q.id, optionId: opt.id }),
      }),
    );
    console.log("  ANSWER:", q.content, "->", opt.text, "| isCorrect:", a.data.isCorrect);
  }
  const fin = await j(
    await fetch(B + "/attempts/" + aid + "/finish", { method: "POST", headers: H }),
  );
  console.log(
    "FINISH ->",
    fin.data.score,
    "/",
    fin.data.total,
    "=",
    fin.data.percentage + "% (kutilgan 1/2 = 50%)",
  );
  const mine = await j(await fetch(B + "/attempts", { headers: H }));
  console.log("MY-ATTEMPTS ->", mine.data.length, "ta");
  if (leak) process.exit(1);
})().catch((e) => {
  console.error("E2E xato:", e.message);
  process.exit(1);
});
