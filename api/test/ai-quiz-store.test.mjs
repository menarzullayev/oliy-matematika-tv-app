/**
 * Characterization of AiQuizService.syncBank (bank -> practice questions) before the quiz store port.
 * A fake Prisma client drives the reads and the create. The create race (unique dedupeKey lost) is the catch path:
 * the row is logged and skipped, the rest of the bank keeps going, and the count only includes what was created.
 */
import { test } from "vitest";
import assert from "node:assert";
import { AiQuizService } from "../dist/ai/ai-quiz.service.js";

const bankRow = (id) => ({
  id,
  type: "single",
  translations: [{ lang: "uz", content: `Savol ${id}: 2+2=?`, explanation: "Javob 4" }],
  topic: { translations: [{ lang: "uz", name: "Arifmetika" }] },
  test: { module: { translations: [{ lang: "uz", name: "Matematika" }] } },
  options: [
    { isCorrect: false, translations: [{ lang: "uz", text: "3" }] },
    { isCorrect: true, translations: [{ lang: "uz", text: "4" }] },
    { isCorrect: false, translations: [{ lang: "uz", text: "5" }] },
  ],
});

/** rows: bank rows; existing: dedupeKeys already stored; failOn: dedupeKeys whose create loses the race. */
const fake = ({ rows, existing = [], failOn = [] }) => {
  const created = [];
  const calls = { questionFind: 0, practiceFind: 0 };
  return {
    created,
    calls,
    question: {
      findMany: async () => {
        calls.questionFind += 1;
        return rows;
      },
    },
    practiceQuestion: {
      findMany: async () => {
        calls.practiceFind += 1;
        return existing.map((dedupeKey) => ({ dedupeKey }));
      },
      create: async ({ data }) => {
        if (failOn.includes(data.dedupeKey))
          throw new Error("Unique constraint failed on dedupeKey");
        created.push(data);
        return { id: `pq-${created.length}` };
      },
    },
  };
};

const svcFor = (client) => new AiQuizService(client, {}, () => ({}));

test("syncBank: every valid bank row is stored once, with the bank dedupe key", async () => {
  const c = fake({ rows: [bankRow("q1"), bankRow("q2")] });
  const added = await svcFor(c).syncBank("matematika", null, 1_000_000_000);
  assert.equal(added, 2);
  assert.deepEqual(
    c.created.map((d) => d.dedupeKey),
    ["bank:q1", "bank:q2"],
  );
  assert.equal(c.created[0].source, "bank");
  assert.equal(c.created[0].sourceRef, "q1");
  assert.equal(c.created[0].verified, true);
});

test("syncBank: a create that loses the unique race is skipped, the next row is still stored, the count excludes it", async () => {
  const c = fake({ rows: [bankRow("q1"), bankRow("q2")], failOn: ["bank:q1"] });
  const added = await svcFor(c).syncBank("matematika", null, 1_000_000_000);
  assert.equal(added, 1);
  assert.deepEqual(
    c.created.map((d) => d.dedupeKey),
    ["bank:q2"],
  );
});

test("syncBank: rows already stored are not created again", async () => {
  const c = fake({ rows: [bankRow("q1"), bankRow("q2")], existing: ["bank:q1"] });
  const added = await svcFor(c).syncBank("matematika", null, 1_000_000_000);
  assert.equal(added, 1);
  assert.deepEqual(
    c.created.map((d) => d.dedupeKey),
    ["bank:q2"],
  );
});

test("syncBank: no bank rows -> 0, nothing created", async () => {
  const c = fake({ rows: [] });
  assert.equal(await svcFor(c).syncBank("matematika", null, 1_000_000_000), 0);
  assert.equal(c.created.length, 0);
});

test("syncBank: a second call inside the sync TTL does no reads and returns 0", async () => {
  const c = fake({ rows: [bankRow("q1")] });
  const svc = svcFor(c);
  const t = 1_000_000_000;
  assert.equal(await svc.syncBank("matematika", null, t), 1);
  assert.equal(await svc.syncBank("matematika", null, t + 1000), 0);
  assert.equal(c.calls.questionFind, 1);
});
