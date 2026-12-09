import { test } from "vitest";
import assert from "node:assert";
import { detectImage, normalizeSolution, runPipeline } from "../dist/solver/domain/solver.js";
import { dailyLimit } from "../dist/solver/application/solver.service.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBP")]);

test("detectImage: faqat bayt mazmuni bo'yicha; boshqa turlar rad", () => {
  assert.equal(detectImage(PNG), "image/png");
  assert.equal(detectImage(JPG), "image/jpeg");
  assert.equal(detectImage(WEBP), "image/webp");
  assert.equal(detectImage(Buffer.from("<svg onload=alert(1)>")), null);
  assert.equal(detectImage(Buffer.from("%PDF-1.7")), null);
  assert.equal(detectImage(Buffer.from("GIF89a")), null);
  assert.equal(detectImage(Buffer.alloc(0)), null);
  assert.equal(detectImage(Buffer.from([0xff, 0xd8])), null, "qisqa JPEG sarlavhasi");
});

test("normalizeSolution: javob-only (qadamsiz) rad etiladi (FR1)", () => {
  assert.equal(normalizeSolution({ steps: [], finalAnswer: "5" }), null);
  assert.equal(normalizeSolution({ steps: ["faqat bitta"], finalAnswer: "5" }), null);
  assert.equal(normalizeSolution({ steps: ["a", "b"], finalAnswer: "" }), null);
  assert.equal(normalizeSolution({ steps: "a b", finalAnswer: "5" }), null);
  assert.equal(normalizeSolution(null), null);
  assert.equal(
    normalizeSolution({ steps: [1, 2, null], finalAnswer: "5" }),
    null,
    "string bo'lmagan qadamlar",
  );
});

test("normalizeSolution: boshqaruv belgilari tozalanadi, uzunlik cheklanadi", () => {
  const s = normalizeSolution({
    steps: ["a\u0000b\u0007", "x".repeat(5000)],
    finalAnswer: "  7  ",
    topic: "t",
  });
  assert.ok(s);
  assert.equal(s.steps[0], "ab");
  assert.equal(s.steps[1].length, 2000);
  assert.equal(s.finalAnswer, "7");
  const many = normalizeSolution({
    steps: Array.from({ length: 100 }, (_, i) => "s" + i),
    finalAnswer: "1",
  });
  assert.equal(many.steps.length, 40);
});

const input = { image: PNG, mime: "image/png", lang: "uz" };
const good = { steps: ["a", "b"], finalAnswer: "9" };
const prov = (o) => ({
  triage: async () => ({ kind: "task" }),
  solve: async () => good,
  verify: async () => ({ agrees: true }),
  ...o,
});

test("runPipeline: task yechiladi va verify roziligi bilan tasdiqlanadi", async () => {
  const r = await runPipeline(prov(), input);
  assert.equal(r.status, "solved");
  assert.equal(r.verified, true);
});

test("runPipeline: verify rozi bo'lmasa yoki xato bersa verified=false (yolg'on tasdiq yo'q)", async () => {
  assert.equal(
    (await runPipeline(prov({ verify: async () => ({ agrees: false }) }), input)).verified,
    false,
  );
  assert.equal(
    (
      await runPipeline(
        prov({
          verify: async () => {
            throw new Error("x");
          },
        }),
        input,
      )
    ).verified,
    false,
  );
  assert.equal(
    (await runPipeline(prov({ verify: async () => ({ agrees: "true" }) }), input)).verified,
    false,
    "string 'true' tasdiq emas",
  );
});

test("runPipeline: task emas -> yechilmaydi; yaroqsiz yechim -> xato", async () => {
  assert.equal(
    (await runPipeline(prov({ triage: async () => ({ kind: "none" }) }), input)).status,
    "not_a_problem",
  );
  assert.equal(
    (await runPipeline(prov({ triage: async () => ({ kind: "check" }) }), input)).status,
    "check_unsupported",
  );
  await assert.rejects(
    runPipeline(prov({ solve: async () => ({ steps: ["x"], finalAnswer: "1" }) }), input),
  );
});

test("dailyLimit: tier bo'yicha ortib boradi", () => {
  assert.ok(dailyLimit("free") < dailyLimit("standart"));
  assert.ok(dailyLimit("standart") < dailyLimit("pro"));
  assert.equal(dailyLimit("nope"), dailyLimit("free"));
});

test("runPipeline: model solvable=false desa -> 'unreadable' (yechim uydirilmaydi, verify chaqirilmaydi)", async () => {
  let verifyCalled = false;
  const r = await runPipeline(
    prov({
      solve: async () => ({
        solvable: false,
        steps: ["savol yo'q", "to'liq emas"],
        finalAnswer: "aniq javob yo'q",
      }),
      verify: async () => {
        verifyCalled = true;
        return { agrees: true };
      },
    }),
    input,
  );
  assert.equal(r.status, "unreadable");
  assert.equal(verifyCalled, false, "rad javob tekshiruvchiga berildi");
  // solvable=true yoki yo'q bo'lsa oddiy oqim
  assert.equal(
    (await runPipeline(prov({ solve: async () => ({ ...good, solvable: true }) }), input)).status,
    "solved",
  );
});
