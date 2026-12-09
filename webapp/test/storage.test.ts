// Run with: node --experimental-strip-types --test test/*.test.ts  (see package.json "test")
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_KEY_LEN,
  MAX_VALUE_LEN,
  ATTEMPT_TTL_MS,
  PREFS_KEY,
  attemptKey,
  isValidKey,
  isValidValue,
  cloudBackend,
  createKv,
  encodeAttemptState,
  decodeAttemptState,
  saveAttemptState,
  loadAttemptState,
  clearAttemptState,
  pruneStaleAttemptStates,
  encodePrefs,
  decodePrefs,
  loadPrefs,
  savePrefs,
  type StorageLike,
  type AttemptState,
} from "../src/storage.ts";

// ───────── fakes ─────────

/** Fake Telegram.WebApp.CloudStorage with the real limits and node-style callbacks. */
function fakeCloud(opts: { failWith?: string; neverCallback?: boolean; throwSync?: boolean } = {}) {
  const store = new Map<string, string>();
  const calls: string[] = [];
  const guard = (key: string, value?: string) => {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(key)) throw new Error("WebAppCloudStorageParamInvalid");
    if (value !== undefined && value.length > 4096)
      throw new Error("WebAppCloudStorageParamInvalid");
  };
  const api = {
    setItem(key: string, value: string, cb?: (e: unknown, r?: boolean) => void) {
      calls.push(`set:${key}`);
      if (opts.throwSync) throw new Error("WebAppMethodUnsupported");
      guard(key, value);
      if (opts.neverCallback) return;
      if (opts.failWith) return cb?.(opts.failWith);
      if (!store.has(key) && store.size >= 1024) return cb?.("STORAGE_KEYS_TOO_MANY");
      store.set(key, value);
      cb?.(null, true);
    },
    getItem(key: string, cb: (e: unknown, v?: string) => void) {
      calls.push(`get:${key}`);
      if (opts.throwSync) throw new Error("WebAppMethodUnsupported");
      guard(key);
      if (opts.neverCallback) return;
      if (opts.failWith) return cb(opts.failWith);
      cb(null, store.get(key) ?? ""); // real API returns "" for a missing key
    },
    removeItem(key: string, cb?: (e: unknown, r?: boolean) => void) {
      calls.push(`remove:${key}`);
      if (opts.throwSync) throw new Error("WebAppMethodUnsupported");
      guard(key);
      if (opts.neverCallback) return;
      if (opts.failWith) return cb?.(opts.failWith);
      cb?.(null, store.delete(key));
    },
    getKeys(cb: (e: unknown, k?: string[]) => void) {
      if (opts.neverCallback) return;
      if (opts.failWith) return cb(opts.failWith);
      cb(null, [...store.keys()]);
    },
  };
  return { api, store, calls };
}

function fakeLocal(
  opts: { throwOnSet?: boolean } = {},
): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      if (opts.throwOnSet) throw new Error("QuotaExceededError");
      map.set(k, v);
    },
    removeItem: (k) => void map.delete(k),
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
  };
}

const AID = "11111111-2222-3333-4444-555555555555";
const NOW = 1_800_000_000_000;
const ctx = { attemptId: AID, total: 30, now: NOW };
const state = (over: Partial<AttemptState> = {}): AttemptState => ({
  v: 1,
  aid: AID,
  i: 4,
  fl: [2, 7],
  t: NOW - 1000,
  ...over,
});

// ───────── key schema / limits ─────────

test("key schema: versioned prefix, charset and length limits", () => {
  assert.equal(attemptKey(AID), `mp1_att_${AID}`);
  assert.equal(PREFS_KEY, "mp1_prefs");
  assert.ok(isValidKey("mp1_att_abc-DEF_09"));
  assert.ok(isValidKey("a".repeat(MAX_KEY_LEN)));
});

test("key schema (negative): empty, too long, illegal chars, non-string", () => {
  assert.equal(isValidKey(""), false);
  assert.equal(isValidKey("a".repeat(MAX_KEY_LEN + 1)), false);
  assert.equal(isValidKey("has space"), false);
  assert.equal(isValidKey("dot.key"), false);
  assert.equal(isValidKey("colon:key"), false);
  assert.equal(isValidKey(123), false);
  assert.equal(attemptKey("bad id!"), null);
  assert.equal(attemptKey("x".repeat(200)), null); // would exceed 128 once prefixed
});

test("value limit: 4096 ok, 4097 rejected", () => {
  assert.ok(isValidValue("x".repeat(MAX_VALUE_LEN)));
  assert.equal(isValidValue("x".repeat(MAX_VALUE_LEN + 1)), false);
  assert.equal(isValidValue(5), false);
});

// ───────── cloud backend ─────────

test("cloud backend: roundtrip, missing key -> null (empty string), remove", async () => {
  const { api } = fakeCloud();
  const b = cloudBackend(api, 200);
  assert.equal(await b.get("mp1_x"), null);
  assert.equal(await b.set("mp1_x", "hello"), true);
  assert.equal(await b.get("mp1_x"), "hello");
  assert.deepEqual(await b.keys(), ["mp1_x"]);
  assert.equal(await b.remove("mp1_x"), true);
  assert.equal(await b.get("mp1_x"), null);
});

test("cloud backend: invalid key/oversized value never reach Telegram", async () => {
  const { api, calls } = fakeCloud();
  const b = cloudBackend(api, 200);
  assert.equal(await b.set("bad key", "v"), false);
  assert.equal(await b.set("mp1_big", "x".repeat(MAX_VALUE_LEN + 1)), false);
  assert.equal(await b.get("bad.key"), null);
  assert.equal(calls.length, 0);
});

test("cloud backend: callback error, sync throw and missing callback all settle safely", async () => {
  assert.equal(
    await cloudBackend(fakeCloud({ failWith: "UNSUPPORTED" }).api, 200).set("mp1_a", "1"),
    false,
  );
  assert.equal(await cloudBackend(fakeCloud({ failWith: "X" }).api, 200).get("mp1_a"), null);
  assert.equal(
    await cloudBackend(fakeCloud({ throwSync: true }).api, 200).set("mp1_a", "1"),
    false,
  );
  assert.equal(await cloudBackend(fakeCloud({ throwSync: true }).api, 200).get("mp1_a"), null);
  const t0 = Date.now();
  assert.equal(await cloudBackend(fakeCloud({ neverCallback: true }).api, 60).get("mp1_a"), null);
  assert.ok(Date.now() - t0 < 1000, "timeout must release the caller");
});

test("cloud backend: 1024-key cap surfaces as a failed write, not a crash", async () => {
  const { api, store } = fakeCloud();
  for (let i = 0; i < 1024; i++) store.set(`k${i}`, "v");
  const b = cloudBackend(api, 200);
  assert.equal(await b.set("mp1_one_more", "v"), false);
  assert.equal(await b.set("k5", "updated"), true); // overwrite of an existing key is allowed
});

// ───────── facade / fallback ─────────

test("fallback: CloudStorage unavailable -> localStorage only", async () => {
  const ls = fakeLocal();
  const kv = createKv({ getCloud: () => undefined, getLocal: () => ls });
  assert.equal(kv.cloudAvailable(), false);
  assert.equal(await kv.set("mp1_a", "1"), true);
  assert.deepEqual(await kv.getBoth("mp1_a"), { cloud: null, local: "1" });
  assert.equal(ls.map.get("mp1_a"), "1");
});

test("fallback: cloud failing still stores locally; both stores failing returns false", async () => {
  const ls = fakeLocal();
  const kv = createKv({
    getCloud: () => fakeCloud({ failWith: "E" }).api,
    getLocal: () => ls,
    timeoutMs: 100,
  });
  assert.equal(await kv.set("mp1_a", "1"), true);
  assert.equal(ls.map.get("mp1_a"), "1");
  const kv2 = createKv({
    getCloud: () => fakeCloud({ failWith: "E" }).api,
    getLocal: () => fakeLocal({ throwOnSet: true }),
    timeoutMs: 100,
  });
  assert.equal(await kv2.set("mp1_a", "1"), false);
});

test("fallback: window.localStorage getter throwing (private mode) is survived", async () => {
  const kv = createKv({
    getCloud: () => undefined,
    getLocal: () => {
      throw new Error("SecurityError");
    },
  });
  assert.equal(await kv.set("mp1_a", "1"), false);
  assert.deepEqual(await kv.getBoth("mp1_a"), { cloud: null, local: null });
  assert.deepEqual(await kv.keys(), []);
});

test("facade: write-through writes both stores; invalid input writes nothing", async () => {
  const c = fakeCloud();
  const ls = fakeLocal();
  const kv = createKv({ getCloud: () => c.api, getLocal: () => ls, timeoutMs: 200 });
  assert.equal(await kv.set("mp1_a", "v"), true);
  assert.equal(c.store.get("mp1_a"), "v");
  assert.equal(ls.map.get("mp1_a"), "v");
  assert.equal(await kv.set("bad key", "v"), false);
  assert.equal(await kv.set("mp1_b", "x".repeat(MAX_VALUE_LEN + 1)), false);
  assert.equal(c.store.has("mp1_b"), false);
  assert.equal(ls.map.has("mp1_b"), false);
});

// ───────── attempt state codec ─────────

test("attempt state: encode/decode roundtrip keeps cursor, flags, draft, rem", () => {
  const s = state({ dr: { q: 4, o: "opt_1-A" }, rem: 321.7 });
  const out = decodeAttemptState(encodeAttemptState(s), ctx);
  assert.deepEqual(out, {
    v: 1,
    aid: AID,
    i: 4,
    fl: [2, 7],
    dr: { q: 4, o: "opt_1-A" },
    rem: 321,
    t: NOW - 1000,
  });
});

test("attempt state contains no answers or correctness (server is the source of truth)", () => {
  const raw = encodeAttemptState(state({ dr: { q: 1, o: "o1" } }));
  assert.ok(!/correct|isCorrect|score|answers|\"ok\"/i.test(raw));
});

test("attempt state: oversized state degrades to <= 4096 chars (drops draft, trims flags)", () => {
  const fl = Array.from({ length: 5000 }, (_, i) => i);
  const raw = encodeAttemptState(state({ fl, dr: { q: 1, o: "o1" } }));
  assert.ok(raw.length <= MAX_VALUE_LEN, `len ${raw.length}`);
  const out = decodeAttemptState(raw, { ...ctx, total: 6000 });
  assert.ok(out && out.fl.length > 100 && out.dr === undefined);
});

test("attempt state (negative): corrupt JSON, wrong version, wrong attempt, bad types", () => {
  assert.equal(decodeAttemptState(null, ctx), null);
  assert.equal(decodeAttemptState("", ctx), null);
  assert.equal(decodeAttemptState("{not json", ctx), null);
  assert.equal(decodeAttemptState("[]", ctx), null);
  assert.equal(decodeAttemptState("null", ctx), null);
  assert.equal(decodeAttemptState(JSON.stringify({ ...state(), v: 2 }), ctx), null);
  assert.equal(decodeAttemptState(JSON.stringify({ ...state(), aid: "other" }), ctx), null);
  assert.equal(decodeAttemptState(JSON.stringify({ ...state(), t: "yesterday" }), ctx), null);
  assert.equal(decodeAttemptState(JSON.stringify({ ...state(), i: "3" }), ctx), null);
  assert.equal(decodeAttemptState("x".repeat(MAX_VALUE_LEN + 1), ctx), null);
});

test("attempt state (negative): stale, from the future, cursor out of range", () => {
  assert.equal(
    decodeAttemptState(JSON.stringify(state({ t: NOW - ATTEMPT_TTL_MS - 1 })), ctx),
    null,
  );
  assert.equal(decodeAttemptState(JSON.stringify(state({ t: NOW + 3_600_000 })), ctx), null);
  assert.equal(decodeAttemptState(JSON.stringify(state({ i: 30 })), ctx), null);
  assert.equal(decodeAttemptState(JSON.stringify(state({ i: -1 })), ctx), null);
  assert.equal(decodeAttemptState(JSON.stringify(state({ i: 1.5 })), ctx), null);
});

test("attempt state (negative): junk flags / draft / rem are sanitised, not trusted", () => {
  const raw = JSON.stringify({
    ...state(),
    fl: [1, 1, 99, -3, "2", 2.5, null, 5],
    dr: { q: 2, o: "<script>" },
    rem: -5,
  });
  const out = decodeAttemptState(raw, ctx);
  assert.deepEqual(out?.fl, [1, 5]);
  assert.equal(out?.dr, undefined);
  assert.equal(out?.rem, undefined);
  const out2 = decodeAttemptState(JSON.stringify({ ...state(), dr: { q: 99, o: "ok" } }), ctx);
  assert.equal(out2?.dr, undefined);
});

// ───────── attempt state persistence ─────────

test("persistence: save -> load from CloudStorage when localStorage is empty (device switch)", async () => {
  const c = fakeCloud();
  const kvA = createKv({ getCloud: () => c.api, getLocal: () => fakeLocal(), timeoutMs: 200 });
  await saveAttemptState(kvA, state({ i: 9, fl: [1] }));
  const kvB = createKv({ getCloud: () => c.api, getLocal: () => fakeLocal(), timeoutMs: 200 }); // other device
  const out = await loadAttemptState(kvB, ctx);
  assert.equal(out?.i, 9);
  assert.deepEqual(out?.fl, [1]);
});

test("persistence: newest copy wins between cloud and local", async () => {
  const c = fakeCloud();
  const ls = fakeLocal();
  const key = attemptKey(AID)!;
  c.store.set(key, encodeAttemptState(state({ i: 3, t: NOW - 5000 })));
  ls.map.set(key, encodeAttemptState(state({ i: 8, t: NOW - 1000 })));
  const kv = createKv({ getCloud: () => c.api, getLocal: () => ls, timeoutMs: 200 });
  assert.equal((await loadAttemptState(kv, ctx))?.i, 8);
  // corrupt newest copy -> falls back to the valid one
  ls.map.set(key, "garbage");
  assert.equal((await loadAttemptState(kv, ctx))?.i, 3);
});

test("persistence: cloud down -> localStorage resume still works", async () => {
  const ls = fakeLocal();
  const kv = createKv({
    getCloud: () => fakeCloud({ failWith: "E" }).api,
    getLocal: () => ls,
    timeoutMs: 100,
  });
  assert.equal(await saveAttemptState(kv, state({ i: 6 })), true);
  assert.equal((await loadAttemptState(kv, ctx))?.i, 6);
});

test("persistence: invalid attempt id is refused (no key), load returns null", async () => {
  const kv = createKv({ getCloud: () => undefined, getLocal: () => fakeLocal() });
  assert.equal(await saveAttemptState(kv, state({ aid: "bad id" })), false);
  assert.equal(await loadAttemptState(kv, { ...ctx, attemptId: "bad id" }), null);
});

test("cleanup after finish removes both stores", async () => {
  const c = fakeCloud();
  const ls = fakeLocal();
  const kv = createKv({ getCloud: () => c.api, getLocal: () => ls, timeoutMs: 200 });
  await saveAttemptState(kv, state());
  assert.equal(c.store.size, 1);
  await clearAttemptState(kv, AID);
  assert.equal(c.store.size, 0);
  assert.equal(ls.map.size, 0);
  assert.equal(await loadAttemptState(kv, ctx), null);
});

test("prune removes other attempts' states but keeps current one and unrelated keys", async () => {
  const c = fakeCloud();
  const ls = fakeLocal();
  const kv = createKv({ getCloud: () => c.api, getLocal: () => ls, timeoutMs: 200 });
  await kv.set("mp1_att_old1", "{}");
  await kv.set("mp1_att_old2", "{}");
  await kv.set(PREFS_KEY, "{}");
  await saveAttemptState(kv, state());
  ls.setItem("access_token", "not-ours"); // synchronous fake
  const removed = await pruneStaleAttemptStates(kv, AID);
  assert.ok(removed >= 2);
  assert.ok(c.store.has(attemptKey(AID)!));
  assert.ok(c.store.has(PREFS_KEY));
  assert.equal(c.store.has("mp1_att_old1"), false);
  assert.equal(ls.map.get("access_token"), "not-ours");
});

// ───────── preferences ─────────

test("prefs: roundtrip and sanitising", () => {
  const raw = encodePrefs({ v: 1, t: NOW, lang: "ru", theme: "dark", haptics: false });
  assert.deepEqual(decodePrefs(raw), { v: 1, t: NOW, lang: "ru", theme: "dark", haptics: false });
  assert.deepEqual(
    decodePrefs(JSON.stringify({ v: 1, t: NOW, lang: "<b>", theme: "pink", haptics: "yes" })),
    { v: 1, t: NOW },
  );
});

test("prefs (negative): corrupt / wrong version / missing timestamp", () => {
  assert.equal(decodePrefs(null), null);
  assert.equal(decodePrefs("{oops"), null);
  assert.equal(decodePrefs(JSON.stringify({ v: 2, t: NOW })), null);
  assert.equal(decodePrefs(JSON.stringify({ v: 1 })), null);
  assert.equal(decodePrefs(JSON.stringify({ v: 1, t: NOW, lang: "uzbek" }))?.lang, undefined);
});

test("prefs: savePrefs merges patches and newest copy wins across devices", async () => {
  const c = fakeCloud();
  const kv = createKv({ getCloud: () => c.api, getLocal: () => fakeLocal(), timeoutMs: 200 });
  await savePrefs(kv, { lang: "ru" }, NOW);
  await savePrefs(kv, { theme: "dark" }, NOW + 10);
  const p = await loadPrefs(kv);
  assert.deepEqual(p, { v: 1, t: NOW + 10, lang: "ru", theme: "dark" });
  // another device (empty local) reads it from the cloud
  const kv2 = createKv({ getCloud: () => c.api, getLocal: () => fakeLocal(), timeoutMs: 200 });
  assert.equal((await loadPrefs(kv2))?.theme, "dark");
  // older local copy loses to the newer cloud copy
  const ls = fakeLocal();
  ls.map.set(PREFS_KEY, encodePrefs({ v: 1, t: NOW - 999, lang: "en" }));
  const kv3 = createKv({ getCloud: () => c.api, getLocal: () => ls, timeoutMs: 200 });
  assert.equal((await loadPrefs(kv3))?.lang, "ru");
});

test("prefs: haptics=false is preserved (false is not 'unset')", async () => {
  const ls = fakeLocal();
  const kv = createKv({ getCloud: () => undefined, getLocal: () => ls });
  await savePrefs(kv, { haptics: false }, NOW);
  assert.equal((await loadPrefs(kv))?.haptics, false);
});
