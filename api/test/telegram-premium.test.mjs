/** Telegram Premium (`is_premium`) is not our paid access (`isPremium`): no way into the app may copy one to the other. */
import { test } from "vitest";
import assert from "node:assert";
import { startApi, login, prerequisitesMissing } from "./_harness.mjs";
import { TelegramCaptureService } from "../dist/webhook/infrastructure/telegram-capture.service.js";
import { AiProService } from "../dist/ai/ai-pro.js";
import { AiGuest } from "../dist/ai/ai-guest.js";
import { AiGuard } from "../dist/ai/domain/guard.js";
import { AiQueueService } from "../dist/ai/ai-queue.service.js";
import { AiSolveService } from "../dist/ai/ai-solve.service.js";

const tgPremium = (id) => ({ id, first_name: "T", language_code: "uz", is_premium: true });

test("Telegram Premium never opens paid access", async () => {
  prerequisitesMissing();
  const api = await startApi({ portBase: 9900, tag: "tgpremium" });
  const { BASE, prisma } = api;
  const paid = async (id) =>
    (await prisma.user.findUniqueOrThrow({ where: { telegramId: String(id) } })).isPremium;
  const got = {}; // path -> did it give paid access
  try {
    const course = await prisma.course.create({
      data: {
        category: "algebra",
        isPremium: true,
        translations: { create: { lang: "uz", title: "K" } },
        lessons: { create: { translations: { create: { lang: "uz", title: "D", body: "M" } } } },
      },
      include: { lessons: true },
    });
    const lesson = (H) =>
      fetch(`${BASE}/lessons/${course.lessons[0].id}`, { headers: H }).then((r) => r.status);

    // login: the first one creates the user, the second one updates it
    for (const step of ["create", "update"]) {
      const { H } = await login(BASE, tgPremium(999400001));
      got[`login ${step}`] = await paid(999400001);
      got[`paid lesson after login ${step}`] = (await lesson(H)) !== 403;
    }

    // a paying user keeps access, whatever Telegram says about its own Premium
    await login(BASE, { ...tgPremium(999400002), is_premium: false });
    await prisma.user.update({
      where: { telegramId: "999400002" },
      data: { isPremium: true },
    });
    const payer = await login(BASE, { ...tgPremium(999400002), is_premium: false });
    const payerKeeps = { paid: await paid(999400002), lesson: await lesson(payer.H) };

    // bot: /start, again for a new and for an existing user
    const capture = new TelegramCaptureService(prisma);
    for (const step of ["create", "update"]) {
      await capture.recordStart(tgPremium(999400003), "");
      got[`/start ${step}`] = await paid(999400003);
    }

    // bot: the three AI entry points that create users (fake Telegram calls, no model)
    const tg = async () => ({ ok: true, result: "https://t.me/$fake" });
    const pro = new AiProService(prisma, { tg, alert: async () => {}, secret: () => "s" });
    await pro.openPro(tgPremium(999400004), 999400004);
    got["/pro"] = await paid(999400004);

    const queue = new AiQueueService(prisma);
    const guest = new AiGuest({
      prisma,
      queue,
      guard: new AiGuard(),
      classifier: () => null,
      tg,
      botUsername: () => "tbot",
    });
    await guest.handle({
      queryId: "Q",
      caller: tgPremium(999400005),
      text: "",
      hasPhoto: false,
      chatId: -1,
    });
    got["guest mode"] = await paid(999400005);

    await new AiSolveService(prisma, queue).handleRequest({
      from: tgPremium(999400006),
      chatId: 999400006,
      messageId: 1,
      kind: "text",
      caption: "salom",
    });
    got["AI solve"] = await paid(999400006);

    const opened = Object.keys(got).filter((path) => got[path]);
    assert.deepEqual(opened, [], "paths that gave paid access without a payment");
    assert.deepEqual(payerKeeps, { paid: true, lesson: 200 }, "login must not clear paid access");
  } finally {
    await api.stop();
  }
});
