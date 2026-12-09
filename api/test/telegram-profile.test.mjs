import { test } from "vitest";
import assert from "node:assert";
import {
  cleanStartParam,
  fullNameOf,
  profileFields,
  extrasFields,
} from "../dist/auth/domain/telegram-profile.js";

test("cleanStartParam: faqat xavfsiz belgilar, max 64", () => {
  assert.equal(cleanStartParam("ref_abc-1"), "ref_abc-1");
  for (const bad of ["", "a b", "<x>", "a".repeat(65), "x/y", undefined, 5, null])
    assert.equal(cleanStartParam(bad), null, String(bad));
});

test("fullNameOf: first+last, bo'sh bo'lsa 'User'", () => {
  assert.equal(fullNameOf({ id: 1, first_name: "Ali", last_name: "Valiyev" }), "Ali Valiyev");
  assert.equal(fullNameOf({ id: 1 }), "User");
});

test("profileFields: last_name alohida, faqat berilgan boolean/URL maydonlar", () => {
  const f = profileFields({
    id: 1,
    first_name: "A",
    last_name: "B",
    username: "u",
    language_code: "ru",
    is_premium: true,
    allows_write_to_pm: false,
    photo_url: "https://t.me/i/u.jpg",
  });
  assert.deepEqual(f, {
    fullName: "A B",
    lastName: "B",
    username: "u",
    tgLanguage: "ru",
    isPremium: true,
    allowsWritePm: false,
    photoUrl: "https://t.me/i/u.jpg",
  });
  const g = profileFields({ id: 2, first_name: "X" });
  assert.equal("isPremium" in g, false, "kelmagan is_premium mavjud qiymatni false bilan BOSMASIN");
  assert.equal("allowsWritePm" in g, false);
  assert.equal("photoUrl" in g, false);
  assert.equal(g.lastName, null);
});

test("profileFields: uzun qiymatlar kesiladi", () => {
  assert.equal(
    profileFields({ id: 1, first_name: "A", username: "u".repeat(200) }).username.length,
    64,
  );
});

test("extrasFields: bo'sh qiymat yozilmaydi", () => {
  assert.deepEqual(extrasFields({ chatType: "sender", chatInstance: "123" }), {
    chatType: "sender",
    chatInstance: "123",
  });
  assert.deepEqual(extrasFields({}), {});
});
