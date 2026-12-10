/**
 * Characterization of the feedback store functions (setRating, setReason) before they move behind a port.
 * A fake Prisma delegate records the calls; the create-race path (insert fails because another request won) is driven directly.
 */
import { test } from "vitest";
import assert from "node:assert";
import { setRating, setReason } from "../dist/ai/ai-feedback.js";

const JOB = "job-1";
const USER = "user-1";

/** A fake aiFeedback delegate: `rows` is the sequence of findUnique results; `createError` makes insert fail. */
const fake = ({ rows = [], createError = null, updateError = null } = {}) => {
  const log = [];
  const queue = [...rows];
  return {
    log,
    aiFeedback: {
      findUnique: async (args) => {
        log.push({ op: "findUnique", args });
        return queue.length ? queue.shift() : null;
      },
      create: async (args) => {
        log.push({ op: "create", args });
        if (createError) throw createError;
        return args.data;
      },
      update: async (args) => {
        log.push({ op: "update", args });
        if (updateError) throw updateError;
        return args.data;
      },
    },
  };
};
const WHERE = { jobId_userId: { jobId: JOB, userId: USER } };

test("setRating: no row -> create, true", async () => {
  const p = fake({ rows: [null] });
  assert.equal(await setRating(p, USER, JOB, "up", "button"), true);
  assert.deepEqual(p.log, [
    { op: "findUnique", args: { where: WHERE } },
    { op: "create", args: { data: { jobId: JOB, userId: USER, rating: "up", source: "button" } } },
  ]);
});

test("setRating: create loses the race and the winner has the same rating -> false, no update", async () => {
  const p = fake({ rows: [null, { rating: "up" }], createError: new Error("unique") });
  assert.equal(await setRating(p, USER, JOB, "up", "button"), false);
  assert.deepEqual(
    p.log.map((e) => e.op),
    ["findUnique", "create", "findUnique"],
  );
});

test("setRating: create loses the race and nothing is there -> feedback_insert_failed", async () => {
  const p = fake({ rows: [null, null], createError: new Error("unique") });
  await assert.rejects(() => setRating(p, USER, JOB, "up", "button"), /feedback_insert_failed/);
});

test("setRating: create loses the race and the winner has the other rating -> switched by update", async () => {
  const p = fake({
    rows: [null, { rating: "down" }, { rating: "down", recheckStatus: "requested" }],
    createError: new Error("unique"),
  });
  assert.equal(await setRating(p, USER, JOB, "up", "reaction"), true);
  const upd = p.log.find((e) => e.op === "update");
  assert.deepEqual(upd.args, {
    where: WHERE,
    data: { rating: "up", source: "reaction", reason: null, recheckStatus: null },
  });
});

test("setRating: same rating already stored -> false, nothing written", async () => {
  const p = fake({ rows: [{ rating: "up" }] });
  assert.equal(await setRating(p, USER, JOB, "up", "button"), false);
  assert.deepEqual(
    p.log.map((e) => e.op),
    ["findUnique"],
  );
});

test("setRating: switch of mind keeps recheck state unless it was requested", async () => {
  const p = fake({ rows: [{ rating: "up" }, { rating: "up", recheckStatus: "done" }] });
  assert.equal(await setRating(p, USER, JOB, "down", "button"), true);
  assert.deepEqual(p.log.find((e) => e.op === "update").args.data, {
    rating: "down",
    source: "button",
    reason: null,
  });
});

test("setReason: not a 👎 -> need_down, no write", async () => {
  const p = fake({ rows: [{ rating: "up", reason: null, recheckStatus: null }] });
  assert.equal(await setReason(p, USER, JOB, "wrong"), "need_down");
  assert.equal(
    p.log.some((e) => e.op === "update"),
    false,
  );
});

test("setReason: same reason again -> dup, no write", async () => {
  const p = fake({ rows: [{ rating: "down", reason: "format", recheckStatus: null }] });
  assert.equal(await setReason(p, USER, JOB, "format"), "dup");
  assert.equal(
    p.log.some((e) => e.op === "update"),
    false,
  );
});

test("setReason: 'wrong' files the re-check once; another reason clears a requested one", async () => {
  const p1 = fake({ rows: [{ rating: "down", reason: null, recheckStatus: null }] });
  assert.equal(await setReason(p1, USER, JOB, "wrong"), "ok");
  assert.deepEqual(p1.log.find((e) => e.op === "update").args.data, {
    reason: "wrong",
    recheckStatus: "requested",
  });
  const p2 = fake({ rows: [{ rating: "down", reason: "wrong", recheckStatus: "requested" }] });
  assert.equal(await setReason(p2, USER, JOB, "format"), "ok");
  assert.deepEqual(p2.log.find((e) => e.op === "update").args.data, {
    reason: "format",
    recheckStatus: null,
  });
});

test("setReason: a finished or running re-check is kept when 'wrong' is sent again", async () => {
  const p = fake({ rows: [{ rating: "down", reason: "format", recheckStatus: "done" }] });
  assert.equal(await setReason(p, USER, JOB, "wrong"), "ok");
  assert.deepEqual(p.log.find((e) => e.op === "update").args.data, { reason: "wrong" });
});
