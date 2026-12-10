/**
 * A database error while the re-engagement loop opts a user out must not stop the loop: the next
 * candidate still gets her message (old code: the write sat inside the same try as the request).
 */
import { test } from "vitest";
import assert from "node:assert";
import { ReengageService } from "../dist/user/application/reengage.service.js";

function fakeRepo(users, { optOutFails = new Set() } = {}) {
  const calls = { optOut: [], lastAt: [] };
  const repo = {
    findReengageCandidates: async () => users,
    findSoonLiveTest: async () => null,
    countRealTestsSince: async () => 0,
    listRecentAttemptFinishes: async () => [],
    listFreezeDays: async () => [],
    countDueReviewItems: async () => 5, // review_due
    setUserOptOut: async (userId) => {
      calls.optOut.push(userId);
      if (optOutFails.has(userId)) throw new Error("db down");
    },
    setLastReengageAt: async (userId) => {
      calls.lastAt.push(userId);
    },
  };
  return { repo, calls };
}

test("a failed opt-out write does not stop the loop", async () => {
  const users = [
    { id: "u1", telegramId: "101", language: "uz" },
    { id: "u2", telegramId: "102", language: "uz" },
  ];
  const { repo, calls } = fakeRepo(users, { optOutFails: new Set(["u1"]) });
  const sent = [];
  const sender = {
    send: async (m) => {
      sent.push(m.telegramId);
      // first person blocked the bot (403), second one accepts the message
      return m.telegramId === "101" ? { ok: false, errorCode: 403 } : { ok: true };
    },
  };
  const svc = new ReengageService(repo, sender);
  const res = await svc.runOnce();

  assert.deepEqual(sent, ["101", "102"], "the second person is still messaged");
  assert.deepEqual(calls.optOut, ["u1"]);
  assert.deepEqual(calls.lastAt, ["u2"]);
  assert.deepEqual(res, { sent: 1, skipped: 1 });
});

test("a successful opt-out write keeps the old result", async () => {
  const users = [{ id: "u1", telegramId: "101", language: "uz" }];
  const { repo, calls } = fakeRepo(users);
  const sender = { send: async () => ({ ok: false, errorCode: 403 }) };
  const res = await new ReengageService(repo, sender).runOnce();
  assert.deepEqual(calls.optOut, ["u1"]);
  assert.deepEqual(calls.lastAt, []);
  assert.deepEqual(res, { sent: 0, skipped: 1 });
});
