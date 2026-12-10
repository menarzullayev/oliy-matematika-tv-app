/**
 * Characterization of the bonus attempt functions (bonusAvailable, consumeBonus, refundBonus) before the bonus store port.
 * consumeBonus runs inside the enqueue transaction. A fake delegate stands in for the transaction client; the same fake
 * passes against the pre-move code and the ported code.
 */
import { test } from "vitest";
import assert from "node:assert";
import { bonusAvailable, consumeBonus, refundBonus } from "../dist/ai/ai-referral.js";

const NOW = new Date("2026-12-11T00:00:00Z");

/** rows: { id, remaining, amount, expiresAt }; `race` makes the next updateMany on that id lose (count 0) that many times. */
const fakeTx = (rows, { race = {} } = {}) => {
  const log = [];
  const live = (where) =>
    rows.filter(
      (r) =>
        (where.userId === undefined || r.userId === where.userId) &&
        r.remaining > 0 &&
        r.expiresAt > where.expiresAt.gt,
    );
  return {
    log,
    aiBonusAttempt: {
      aggregate: async ({ where }) => {
        log.push({ op: "aggregate", where });
        const sum = live(where).reduce((a, r) => a + r.remaining, 0);
        return { _sum: { remaining: live(where).length ? sum : null } };
      },
      findFirst: async ({ where, orderBy }) => {
        log.push({ op: "findFirst", where, orderBy });
        const c = live(where).sort((a, b) => a.expiresAt - b.expiresAt);
        return c[0] ? { id: c[0].id } : null;
      },
      updateMany: async ({ where, data }) => {
        log.push({ op: "updateMany", where, data });
        if (race[where.id] > 0) {
          race[where.id] -= 1;
          return { count: 0 };
        }
        const r = rows.find((x) => x.id === where.id);
        if (!r) return { count: 0 };
        if (where.remaining?.gt !== undefined && !(r.remaining > where.remaining.gt))
          return { count: 0 };
        if (where.remaining !== undefined && typeof where.remaining === "number") {
          if (r.remaining !== where.remaining) return { count: 0 };
        }
        if (data.remaining?.decrement) r.remaining -= data.remaining.decrement;
        if (data.remaining?.increment) r.remaining += data.remaining.increment;
        return { count: 1 };
      },
      findUnique: async ({ where }) => {
        log.push({ op: "findUnique", where });
        const r = rows.find((x) => x.id === where.id);
        return r ? { amount: r.amount, remaining: r.remaining } : null;
      },
    },
  };
};
const row = (over) => ({
  id: "b1",
  userId: "u1",
  remaining: 2,
  amount: 2,
  expiresAt: new Date("2026-12-20T00:00:00Z"),
  ...over,
});

test("bonusAvailable: sums the live attempts of the user only", async () => {
  const tx = fakeTx([
    row({ id: "a", remaining: 2 }),
    row({ id: "b", remaining: 3, userId: "other" }),
    row({ id: "c", remaining: 1, expiresAt: new Date("2026-12-01T00:00:00Z") }),
  ]);
  assert.equal(await bonusAvailable(tx, "u1", NOW), 2);
  assert.equal(await bonusAvailable(fakeTx([]), "u1", NOW), 0);
});

test("consumeBonus: takes one attempt from the row that expires first; returns that row id", async () => {
  const rows = [
    row({ id: "late", expiresAt: new Date("2026-12-25T00:00:00Z"), remaining: 1 }),
    row({ id: "early", expiresAt: new Date("2026-12-15T00:00:00Z"), remaining: 1 }),
  ];
  const tx = fakeTx(rows);
  assert.equal(await consumeBonus(tx, "u1", NOW), "early");
  assert.equal(rows.find((r) => r.id === "early").remaining, 0);
  assert.equal(rows.find((r) => r.id === "late").remaining, 1);
});

test("consumeBonus: nothing live -> null, nothing written", async () => {
  const tx = fakeTx([row({ remaining: 0 })]);
  assert.equal(await consumeBonus(tx, "u1", NOW), null);
  assert.equal(
    tx.log.some((e) => e.op === "updateMany"),
    false,
  );
});

test("consumeBonus: a lost race on the row is retried and the next row is used", async () => {
  const rows = [
    row({ id: "x", remaining: 1 }),
    row({ id: "y", remaining: 1, expiresAt: new Date("2026-12-30T00:00:00Z") }),
  ];
  const tx = fakeTx(rows, { race: { x: 1 } });
  assert.equal(await consumeBonus(tx, "u1", NOW), "x");
  assert.equal(rows.find((r) => r.id === "x").remaining, 0);
});

test("consumeBonus: five lost races in a row -> null (no infinite loop)", async () => {
  const tx = fakeTx([row({ id: "x", remaining: 1 })], { race: { x: 99 } });
  assert.equal(await consumeBonus(tx, "u1", NOW), null);
  assert.equal(tx.log.filter((e) => e.op === "updateMany").length, 5);
});

test("refundBonus: gives one attempt back when the row has been used; not when it is full or missing", async () => {
  const rows = [
    row({ id: "r", amount: 2, remaining: 1 }),
    row({ id: "full", amount: 2, remaining: 2 }),
  ];
  const tx = fakeTx(rows);
  assert.equal(await refundBonus(tx, "r"), true);
  assert.equal(rows.find((r) => r.id === "r").remaining, 2);
  assert.equal(await refundBonus(tx, "full"), false);
  assert.equal(await refundBonus(tx, "missing"), false);
});
