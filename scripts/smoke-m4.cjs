// M4 Live + Duel — E2E smoke (REST + Socket.IO).
// Boot alohida portда (throwaway DB nusxasi) — 8010 prod'ga TEGMAYDI.
const crypto = require("crypto");
const path = require("path");
// socket.io-client webapp node_modules'da — to'g'ridan-to'g'ri yo'l bilan yuklaymiz.
const { io } = require(path.resolve(__dirname, "../webapp/node_modules/socket.io-client"));

const token = process.env.BOT_TOKEN;
const PORT = process.env.SMOKE_PORT || "8765";
const B = `http://127.0.0.1:${PORT}/api/v1`;
const ROOT = "8772069529"; // superadmin (ROOT_TELEGRAM_IDS)

function initData(id) {
  const p = new URLSearchParams();
  p.set("user", JSON.stringify({ id, first_name: "Smoke", language_code: "uz" }));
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
  // 1) superadmin login
  const login = await j(
    await fetch(B + "/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: initData(Number(ROOT)) }),
    }),
  );
  const tokenA = login.data.accessToken;
  const H = { Authorization: "Bearer " + tokenA };
  console.log("LOGIN ->", login.data.user.role);

  // 2) mavjud savol id'larni ol (M1 Question)
  const tests = await j(await fetch(B + "/tests?lang=uz", { headers: H }));
  const detail = await j(
    await fetch(B + "/tests/" + tests.data[0].id + "?lang=uz", { headers: H }),
  );
  const qids = detail.data.questions.map((q) => q.id);
  console.log("QIDS ->", qids.length, "savol");

  // 3) admin: live-test yaratish
  const create = await j(
    await fetch(B + "/admin/live-tests", {
      method: "POST",
      headers: { ...H, "Content-Type": "application/json" },
      body: JSON.stringify({
        questionIds: qids,
        basePoints: 100,
        timeLimitMinutes: 5,
        translations: [{ lang: "uz", name: "Smoke Live", description: "test" }],
      }),
    }),
  );
  const ltId = create.data.id;
  console.log("CREATE LIVE ->", ltId, "| savol:", create.data.questionCount);

  // 4) live-tests ro'yxati (i18n)
  const list = await j(await fetch(B + "/live-tests?lang=uz", { headers: H }));
  console.log("LIVE LIST ->", list.data.length, "ta | 1-chi:", list.data[0] && list.data[0].name);

  // 5) live-test detail — is_correct SIZMASLIGI
  const ltDetail = await j(await fetch(B + "/live-tests/" + ltId + "?lang=uz", { headers: H }));
  const leak = /is_?correct/i.test(JSON.stringify(ltDetail.data));
  console.log(
    "LIVE DETAIL ->",
    ltDetail.data.questions.length,
    "savol | is_correct leak:",
    leak ? "BOR (XATO!)" : "YOQ (server-only OK)",
  );

  // 6) REST join
  const joinRes = await j(
    await fetch(B + "/live-tests/" + ltId + "/join", { method: "POST", headers: H }),
  );
  const sessionId = joinRes.data.sessionId;
  console.log("JOIN ->", sessionId, "| score:", joinRes.data.score);

  // 7) Socket.IO: join_session + answer + leaderboard_update
  await new Promise((resolve, reject) => {
    const sock = io(`http://127.0.0.1:${PORT}`, {
      auth: { token: tokenA },
      transports: ["websocket"],
    });
    let lbCount = 0;
    let answered = 0;
    const timer = setTimeout(() => {
      sock.close();
      reject(new Error("socket timeout"));
    }, 8000);

    sock.on("connect", () => {
      console.log("SOCKET connected:", sock.id);
      sock.emit("join_session", { liveTestId: ltId });
    });
    sock.on("auth_error", (e) => {
      clearTimeout(timer);
      sock.close();
      reject(new Error("auth_error: " + e.message));
    });
    sock.on("joined", (r) => {
      console.log("SOCKET joined session:", r.sessionId);
      // birinchi savolga to'g'ri javob (option[correctga qat'iy emas, sanoq muhim)
      const q = ltDetail.data.questions[0];
      sock.emit("answer", { sessionId: r.sessionId, questionId: q.id, optionId: q.options[0].id });
    });
    sock.on("answer_result", (r) => {
      answered++;
      console.log("SOCKET answer_result -> isCorrect:", r.isCorrect, "| score:", r.score);
      if (answered < ltDetail.data.questions.length) {
        const q = ltDetail.data.questions[answered];
        sock.emit("answer", { sessionId, questionId: q.id, optionId: q.options[0].id });
      } else {
        sock.emit("complete", { sessionId });
      }
    });
    sock.on("leaderboard_update", (b) => {
      lbCount++;
      const top = b.leaderboard[0];
      if (lbCount % 2 === 0 || answered >= ltDetail.data.questions.length) {
        console.log(
          "SOCKET leaderboard_update -> top:",
          top && top.fullName,
          top && top.score,
          "rank",
          top && top.rank,
        );
      }
    });
    sock.on("completed", (r) => {
      console.log("SOCKET completed -> score:", r.score, "| isCompleted:", r.isCompleted);
      clearTimeout(timer);
      sock.close();
      resolve();
    });
    sock.on("live_error", (e) => {
      clearTimeout(timer);
      sock.close();
      reject(new Error("live_error: " + e.message));
    });
  });

  // 8) REST leaderboard
  const lb = await j(await fetch(B + "/live-tests/" + ltId + "/leaderboard", { headers: H }));
  console.log(
    "REST LEADERBOARD ->",
    lb.data.leaderboard.length,
    "ishtirokchi | top score:",
    lb.data.leaderboard[0] && lb.data.leaderboard[0].score,
  );

  // 9) Duel (bot bilan) — start
  const duel = await j(
    await fetch(B + "/duels", {
      method: "POST",
      headers: { ...H, "Content-Type": "application/json" },
      body: JSON.stringify({ lang: "uz" }),
    }),
  );
  const duelId = duel.data.duelId;
  const duelLeak = /is_?correct|score2/i.test(JSON.stringify(duel.data));
  console.log(
    "DUEL START ->",
    duelId,
    "| vsBot:",
    duel.data.vsBot,
    "| savol:",
    duel.data.questions.length,
    "| score2 leak:",
    duelLeak ? "BOR (XATO!)" : "YOQ (OK)",
  );

  // 10) Duel javoblar (REST) + finish
  for (const q of duel.data.questions) {
    const a = await j(
      await fetch(B + "/duels/" + duelId + "/answer", {
        method: "POST",
        headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: q.id, optionId: q.options[0].id }),
      }),
    );
    process.stdout.write(`  DUEL ANSWER isCorrect:${a.data.isCorrect} score:${a.data.score} `);
  }
  console.log("");
  const fin = await j(
    await fetch(B + "/duels/" + duelId + "/finish", { method: "POST", headers: H }),
  );
  console.log(
    "DUEL RESULT -> score1:",
    fin.data.score1,
    "vs score2(bot):",
    fin.data.score2,
    "| winner:",
    fin.data.winner,
  );

  // 11) RBAC: oddiy user admin endpoint'ga (403 kutiladi)
  const u2 = await j(
    await fetch(B + "/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: initData(555000111) }),
    }),
  );
  const r403 = await fetch(B + "/admin/live-tests", {
    method: "POST",
    headers: { Authorization: "Bearer " + u2.data.accessToken, "Content-Type": "application/json" },
    body: JSON.stringify({ translations: [] }),
  });
  console.log(
    "RBAC oddiy user -> admin/live-tests:",
    r403.status,
    r403.status === 403 ? "(403 OK)" : "(XATO!)",
  );

  if (leak || duelLeak) process.exit(1);
  console.log("\n✅ M4 SMOKE OK");
})().catch((e) => {
  console.error("M4 SMOKE xato:", e.message);
  process.exit(1);
});
