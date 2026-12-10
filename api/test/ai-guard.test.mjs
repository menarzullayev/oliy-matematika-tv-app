import { test } from "vitest";
import assert from "node:assert";
import {
  AiGuard,
  guardOptionsFromEnv,
  DEFAULT_GUARD,
  MAX_IMAGE_BYTES,
} from "../dist/ai/domain/guard.js";

const T0 = 1_000_000;
const ok = (g, u, now, extra = {}) => g.check(u, { now, activeJobs: 0, ...extra });

test("guard: daqiqada 6 ta o'tadi, 7-si to'xtatiladi (ogohlantirish), oyna o'tgach yana ochiladi", () => {
  const g = new AiGuard();
  for (let i = 0; i < 6; i++) assert.equal(ok(g, "u", T0 + i * 1000).allow, true);
  const v = ok(g, "u", T0 + 7000);
  assert.deepEqual([v.allow, v.reason, v.notify], [false, "rate", true]);
  assert.ok(v.retryAfterSec >= 1 && v.retryAfterSec <= 60);
  assert.equal(ok(g, "u", T0 + 61_000).allow, true, "birinchi xabar oynadan chiqdi");
});

test("guard: takroriy ogohlantirish -> 10 daqiqa pauza; pauzada jim; pauza tugagach ochiladi", () => {
  const g = new AiGuard();
  for (let i = 0; i < 6; i++) ok(g, "u", T0 + i * 100);
  assert.equal(ok(g, "u", T0 + 1000).reason, "rate"); // strike 1
  const quiet = ok(g, "u", T0 + 2000);
  assert.deepEqual([quiet.reason, quiet.notify], ["rate", false], "5 s ichida takror xabar yo'q");
  const p = ok(g, "u", T0 + 10_000); // strike 2
  assert.deepEqual([p.reason, p.notify], ["paused", true]);
  assert.equal(p.retryAfterSec, 600);
  const during = ok(g, "u", T0 + 60_000);
  assert.deepEqual([during.reason, during.notify], ["paused", false]);
  assert.equal(ok(g, "u", T0 + 10_000 + 600_001).allow, true);
});

test("guard: bir vaqtda 1 faol ish (busy), keyin ochiladi; busy ogohlantirishi pauzaga olib bormaydi", () => {
  const g = new AiGuard();
  assert.equal(ok(g, "u", T0).allow, true);
  const b = g.check("u", { now: T0 + 1000, activeJobs: 1 });
  assert.deepEqual([b.allow, b.reason, b.notify], [false, "busy", true]);
  for (let i = 0; i < 4; i++)
    assert.equal(g.check("u", { now: T0 + 2000 + i * 6000, activeJobs: 2 }).reason, "busy");
  assert.equal(g.check("u", { now: T0 + 40_000, activeJobs: 0 }).allow, true);
});

test("guard: rasm > 10 MB rad (limitning o'zi o'tadi); noma'lum/yaroqsiz hajm bloklanmaydi", () => {
  const g = new AiGuard();
  assert.equal(ok(g, "u", T0, { imageBytes: MAX_IMAGE_BYTES }).allow, true);
  const v = ok(g, "u", T0 + 10_000, { imageBytes: MAX_IMAGE_BYTES + 1 });
  assert.deepEqual([v.allow, v.reason, v.notify], [false, "too_big", true]);
  let i = 0;
  for (const bad of [undefined, NaN, -5, Infinity])
    assert.equal(ok(g, "x" + i++, T0, { imageBytes: bad }).allow, true, String(bad));
});

test("guard: foydalanuvchilar mustaqil; manfiy activeJobs 0 deb olinadi", () => {
  const g = new AiGuard();
  for (let i = 0; i < 6; i++) ok(g, "a", T0 + i);
  assert.equal(ok(g, "a", T0 + 10).allow, false);
  assert.equal(ok(g, "b", T0 + 10).allow, true);
  assert.equal(g.check("c", { now: T0, activeJobs: -3 }).allow, true);
});

test("guard: sozlamalar tekshiriladi (manfiy testlar); env faqat yaroqli qiymatni oladi", () => {
  for (const bad of [0, -1, 1.5, NaN, Infinity])
    assert.throws(() => new AiGuard({ perMinute: bad }), RangeError, String(bad));
  assert.throws(() => new AiGuard({ pauseMs: 0 }), RangeError);
  assert.deepEqual(
    guardOptionsFromEnv({ AI_RATE_PER_MIN: "abc", AI_PAUSE_MIN: "-3", AI_MAX_IMAGE_MB: "0" }),
    DEFAULT_GUARD,
  );
  const o = guardOptionsFromEnv({ AI_RATE_PER_MIN: "3", AI_PAUSE_MIN: "1", AI_MAX_IMAGE_MB: "2" });
  assert.deepEqual([o.perMinute, o.pauseMs, o.maxImageBytes], [3, 60_000, 2 * 1024 * 1024]);
});

test("guard: bo'sh turgan foydalanuvchilar tozalanadi (xotira o'smaydi)", () => {
  const g = new AiGuard();
  for (let i = 0; i < 50; i++) ok(g, "u" + i, T0);
  assert.equal(g.size, 50);
  ok(g, "late", T0 + 3_600_000);
  assert.equal(g.size, 1);
});
