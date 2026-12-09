import { test } from "vitest";
import assert from "node:assert";
import { canAccessMaterial } from "../dist/materials/domain/access.js";

const freeItem = { tier: "free", isPremium: false, isDemo: false };
const demoItem = { tier: "pro", isPremium: true, isDemo: true };
const premiumItem = { tier: "standart", isPremium: true, isDemo: false };
const proItem = { tier: "pro", isPremium: true, isDemo: false };

const freeUser = { isPremium: false, role: "user" };
const premiumUser = { isPremium: true, role: "user" };
const adminUser = { isPremium: false, role: "admin" };
const superUser = { isPremium: false, role: "superadmin" };

// ── admin/superadmin ─────────────────────────────
test("admin barcha materiallarni ko'radi (premium ham)", () => {
  assert.equal(canAccessMaterial(proItem, adminUser), true);
  assert.equal(canAccessMaterial(premiumItem, adminUser), true);
});
test("superadmin barcha materiallarni ko'radi", () => {
  assert.equal(canAccessMaterial(proItem, superUser), true);
});

// ── demo ─────────────────────────────────────────
test("demo material hammaga ochiq (premium bo'lsa ham)", () => {
  assert.equal(canAccessMaterial(demoItem, freeUser), true);
});

// ── free ─────────────────────────────────────────
test("free (premium emas) material free-user'ga ochiq", () => {
  assert.equal(canAccessMaterial(freeItem, freeUser), true);
});

// ── premium gate (ASOSIY xavfsizlik) ─────────────
test("premium material free-user'ga YOPIQ", () => {
  assert.equal(canAccessMaterial(premiumItem, freeUser), false);
  assert.equal(canAccessMaterial(proItem, freeUser), false);
});
test("premium material premium-user'ga ochiq", () => {
  assert.equal(canAccessMaterial(premiumItem, premiumUser), true);
  assert.equal(canAccessMaterial(proItem, premiumUser), true);
});

// ── chegaraviy holat: tier=free lekin isPremium=true ──
test("tier=free lekin isPremium=true → premium talab qilinadi", () => {
  const item = { tier: "free", isPremium: true, isDemo: false };
  assert.equal(canAccessMaterial(item, freeUser), false);
  assert.equal(canAccessMaterial(item, premiumUser), true);
});
