/** [workstream F] Onboarding: static sample obeys the aisolver lint rules; language follows replyLang; no DB writes. */
import { test } from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  OB_SAMPLE,
  OB_TEXT,
  onboardingStart,
  onboardingSample,
  onboardingLang,
  makeOnboarding,
} from "../dist/ai/ai-onboarding.js";

const LANGS = ["uz_latn", "uz_cyrl", "ru"];
const MAX_FORMULA_CHARS = 30;

// port of ai-worker/aisolver/lint.py (formula width, tables, $$ balance)
function visibleLen(tex) {
  let t = tex.replace(/\\(left|right|,|;|!|quad|qquad| )/g, "");
  t = t.replace(/\\(frac|dfrac|tfrac)/g, "");
  t = t.replace(/\\[a-zA-Z]+/g, "x");
  t = t.replace(/[{}_^\s&]/g, "");
  return [...t].length;
}
function lintJs(text) {
  const problems = [];
  text = text.replace(/\\\$/g, "");
  if ((text.match(/\$\$/g) ?? []).length % 2) problems.push("unbalanced $$");
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*\|.*\|\s*$/.test(line)) problems.push(`line ${i + 1}: markdown table`);
    if ((line.match(/\$\$/g) ?? []).length === 1)
      problems.push(`line ${i + 1}: $$ must open and close on one line`);
  });
  if (/<table/i.test(text)) problems.push("html table");
  const blocks = [...text.matchAll(/\$\$(.+?)\$\$/gs)].map((m) => m[1]);
  const inline = [...text.matchAll(/(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g)].map((m) => m[1]);
  for (const body of [...blocks, ...inline])
    if (visibleLen(body) > MAX_FORMULA_CHARS) problems.push(`formula too wide: ${body}`);
  return problems;
}

test("lint portining o'zi to'g'ri ishlaydi (NEGATIV): keng formula, jadval, juft bo'lmagan $$ topiladi", () => {
  assert.ok(lintJs("$$" + "a+".repeat(20) + "b$$").length > 0);
  assert.ok(lintJs("| a | b |").length > 0);
  assert.ok(lintJs("<table compact><tr><td>1</td></tr></table>").length > 0);
  assert.ok(lintJs("$$x=1\nx=2$$").length > 0);
  assert.ok(lintJs("a $$x=1$$ b $$").length > 0);
  assert.deepEqual(lintJs("$$x=1$$ va $y=2$"), []);
});

test("namuna: har uch tilda lint toza (formula <=30, jadval yo'q)", () => {
  for (const l of LANGS) assert.deepEqual(lintJs(OB_SAMPLE[l]), [], l);
});

test("namuna: python aisolver.lint bilan ham toza (python bo'lsa)", (t) => {
  const here = dirname(fileURLToPath(import.meta.url));
  const worker = join(here, "..", "..", "ai-worker");
  if (!existsSync(join(worker, "aisolver", "lint.py"))) return t.skip("ai-worker yo'q");
  for (const l of LANGS) {
    const r = spawnSync(
      process.env.AI_PYTHON || "python",
      [
        "-c",
        "import sys,json;from aisolver.lint import lint;print(json.dumps(lint(sys.stdin.read())))",
      ],
      { cwd: worker, input: OB_SAMPLE[l], encoding: "utf8" },
    );
    if (r.error || r.status !== 0) return t.skip("python ishlamadi");
    assert.deepEqual(JSON.parse(r.stdout), [], l);
  }
});

test("namuna: javob to'g'ri (x=2 va x=3), bo'lim sarlavhalari va tilga mos matn", () => {
  for (const l of LANGS) {
    assert.match(OB_SAMPLE[l], /x_1=\\frac\{5\+1\}\{2\}=3/);
    assert.match(OB_SAMPLE[l], /x_2=\\frac\{5-1\}\{2\}=2/);
    assert.match(OB_SAMPLE[l], /x=2.*x=3/s);
  }
  assert.match(OB_SAMPLE.uz_latn, /\*\*Shart\./);
  assert.match(OB_SAMPLE.uz_cyrl, /\*\*Шарт\./);
  assert.match(OB_SAMPLE.ru, /\*\*Условие\./);
  assert.ok(
    !/[А-Яа-я]/.test(OB_SAMPLE.uz_latn) &&
      !/[A-Za-z]{4}/.test(OB_SAMPLE.uz_cyrl.replace(/\$[^$]*\$|\\[a-z]+/g, "")),
  );
});

test("matnlar: har tilda to'liq, tugma 'Namuna masala', 'Sinab ko'r: rasm yoki matn yubor'", () => {
  for (const key of Object.keys(OB_TEXT))
    for (const l of LANGS) assert.ok(OB_TEXT[key][l].length > 5, `${key}/${l}`);
  assert.equal(OB_TEXT.button.uz_latn, "📝 Namuna masala");
  assert.equal(OB_TEXT.follow.uz_latn, "Sinab ko'r: rasm yoki matn yubor.");
  assert.equal(onboardingStart("ru").sampleLabel, OB_TEXT.button.ru);
  assert.equal(onboardingSample("uz_cyrl").markdown, OB_SAMPLE.uz_cyrl);
  // Telegram callback/HTML: matnlarda HTML maxsus belgi yo'q (start xabari parse_mode HTML)
  for (const l of LANGS) assert.ok(!/[<>&]/.test(OB_TEXT.greeting[l] + OB_TEXT.follow[l]), l);
});

const fakePrisma = (row) => {
  const calls = [];
  return {
    calls,
    user: {
      findUnique: async (a) => {
        calls.push(a);
        if (row === "throw") throw new Error("db");
        return row;
      },
    },
  };
};

test("til: saqlangan replyLang > Telegram ru > lotin; foydalanuvchi yo'q yoki DB xato => lotin", async () => {
  assert.equal(
    await onboardingLang(fakePrisma({ replyLang: "uz_cyrl", tgLanguage: "ru" }), { id: 1 }),
    "uz_cyrl",
  );
  assert.equal(
    await onboardingLang(fakePrisma({ replyLang: null, tgLanguage: "ru" }), { id: 1 }),
    "ru",
  );
  assert.equal(
    await onboardingLang(fakePrisma({ replyLang: null, tgLanguage: "uz" }), { id: 1 }),
    "uz_latn",
  );
  assert.equal(
    await onboardingLang(fakePrisma(null), { id: 1, language_code: "ru" }),
    "ru",
    "yangi foydalanuvchi: from.language_code",
  );
  assert.equal(await onboardingLang(fakePrisma(null), { id: 1 }), "uz_latn");
  assert.equal(await onboardingLang(fakePrisma("throw"), { id: 1 }), "uz_latn");
  assert.equal(
    await onboardingLang(fakePrisma({ replyLang: "klingon", tgLanguage: null }), { id: 1 }),
    "uz_latn",
    "noma'lum qiymat rad",
  );
});

test("makeOnboarding: faqat o'qiydi (findUnique), yozmaydi; tilga mos namuna qaytadi", async () => {
  const p = fakePrisma({ replyLang: "ru", tgLanguage: null });
  const o = makeOnboarding(p);
  assert.equal((await o.sample({ id: 9 })).markdown, OB_SAMPLE.ru);
  assert.equal((await o.start({ id: 9 })).sampleLabel, OB_TEXT.button.ru);
  assert.equal(p.calls.length, 2);
  assert.deepEqual(
    Object.keys(p.user),
    ["findUnique"],
    "yozish usullari berilmagan: kvota/ish yaratib bo'lmaydi",
  );
});
