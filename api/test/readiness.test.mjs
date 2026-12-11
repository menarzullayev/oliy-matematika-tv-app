/**
 * /ready (0008.22): ready only when the process has finished listening and the database answers SELECT 1.
 */
import { test } from "vitest";
import assert from "node:assert";
import { isApiReady } from "../src/shared/infrastructure/readiness.ts";

test("not started: not ready, the database is not asked", async () => {
  let asked = false;
  const db = {
    $queryRaw: async () => {
      asked = true;
    },
  };
  assert.equal(await isApiReady(db, () => false), false);
  assert.equal(asked, false);
});

test("started and database answers: ready", async () => {
  const db = { $queryRaw: async () => [{ "?column?": 1 }] };
  assert.equal(await isApiReady(db, () => true), true);
});

test("started and database fails: not ready", async () => {
  const db = {
    $queryRaw: async () => {
      throw new Error("connection refused");
    },
  };
  assert.equal(await isApiReady(db, () => true), false);
});
