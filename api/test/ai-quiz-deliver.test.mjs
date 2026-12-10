/**
 * Characterization of AiQuizService.deliver for AI-generated items, before the quiz store port covers the item create.
 * Fake Prisma, queue and Telegram; the generator is stubbed. Pins: verified-only items, the create race (a lost
 * insert still sends the stored row when it exists, and skips the item when it does not), and the sent count.
 */
import { test } from "vitest";
import assert from "node:assert";
import { AiQuizService } from "../dist/ai/ai-quiz.service.js";

const itemOk = (stem, verified = true) => ({
  stem,
  options: ["3", "4", "5"],
  correct_indices: [1],
  explanation: "Javob 4",
  verified,
});

const make = ({ items, failOn = [], existing = {} }) => {
  const created = [];
  const sent = [];
  const prisma = {
    practiceQuestion: {
      create: async ({ data }) => {
        if (failOn.includes(data.dedupeKey))
          throw new Error("Unique constraint failed on dedupeKey");
        created.push(data);
        return { id: `pq-${created.length}` };
      },
      findUnique: async ({ where }) => existing[where.dedupeKey] ?? null,
      update: async () => ({}),
    },
    aiJob: {
      findUnique: async () => ({ meta: "{}" }),
      update: async () => ({}),
    },
  };
  const queue = {
    start: async () => {},
    complete: async () => {},
    fail: async () => {},
  };
  const deps = () => ({
    tg: async (method) => {
      sent.push(method);
      return { ok: true };
    },
  });
  const svc = new AiQuizService(prisma, queue, deps);
  svc.runGenerate = async () => ({
    status: "ok",
    cost_usd: 0.05,
    topic: "algebra",
    subject: "matematika",
    items,
  });
  return { svc, created, sent };
};

const DELIVER = (svc) =>
  svc.deliver(
    "job-1",
    { statement: "2+2", solution: "4" },
    9400,
    { subject: "matematika", topic: null, stem: null },
    [],
    2,
    null,
  );

test("deliver AI items: verified items are stored and sent; an unverified item is never stored", async () => {
  const { svc, created, sent } = make({
    items: [itemOk("2+2=?"), itemOk("3+3=?", false), itemOk("4+4=?")],
  });
  await DELIVER(svc);
  assert.equal(created.length, 2, "only the two verified items are stored");
  assert.equal(
    created.every((d) => d.source === "ai" && d.verified === true),
    true,
  );
  assert.equal(sent.filter((m) => m === "sendPoll").length, 2);
});

test("deliver AI items: a create that loses the race with the row present -> the row is served (poll sent)", async () => {
  const items = [itemOk("2+2=?")];
  const probe = make({ items });
  // find the key the service will use by letting one create succeed first
  await DELIVER(probe.svc);
  const key = probe.created[0].dedupeKey;
  const { svc, created, sent } = make({
    items,
    failOn: [key],
    existing: { [key]: { id: "existing-1" } },
  });
  await DELIVER(svc);
  assert.equal(created.length, 0, "the insert lost the race, nothing new is stored");
  assert.equal(sent.filter((m) => m === "sendPoll").length, 1, "the stored row is still sent");
});

test("deliver AI items: a lost race with nothing stored is skipped and the other items still go out", async () => {
  const items = [itemOk("2+2=?"), itemOk("5+5=?")];
  const probe = make({ items });
  await DELIVER(probe.svc);
  const firstKey = probe.created[0].dedupeKey;
  const { svc, created, sent } = make({ items, failOn: [firstKey] });
  await DELIVER(svc);
  assert.equal(created.length, 1);
  assert.equal(sent.filter((m) => m === "sendPoll").length, 1);
});
