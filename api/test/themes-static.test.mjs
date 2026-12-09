/** F8 tema tizimi: StylePicker id'lari va themes.css bloklari bir-biriga mos (drift qorovuli). */
import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "webapp", "src");
const picker = readFileSync(join(web, "StylePicker.tsx"), "utf-8");
const css = readFileSync(join(web, "themes.css"), "utf-8");
const ids = [...picker.match(/STYLE_IDS = \[([\s\S]*?)\] as const/)[1].matchAll(/"([a-z]+)"/g)].map(
  (m) => m[1],
);

test("12 uslub: dashboard + 11; har birida yorug' va qorong'i CSS bloki bor", () => {
  assert.equal(ids.length, 12);
  assert.equal(ids[0], "dashboard");
  for (const id of ids.slice(1)) {
    assert.ok(
      new RegExp(`^\\[data-style="${id}"\\] \\{`, "m").test(css),
      `${id}: yorug' blok yo'q`,
    );
    assert.ok(
      new RegExp(`^\\[data-style="${id}"\\]\\[data-theme="dark"\\] \\{`, "m").test(css),
      `${id}: qorong'i blok yo'q`,
    );
  }
});

test("har uslub zarur tokenlarni beradi", () => {
  const need = [
    "--canvas",
    "--text",
    "--muted",
    "--surface",
    "--surface-2",
    "--border",
    "--brand",
    "--live",
    "--shadow",
    "--page-bg",
    "--st-r",
    "--st-bw",
  ];
  for (const id of ids.slice(1)) {
    const m = css.match(new RegExp(`^\\[data-style="${id}"\\] \\{([\\s\\S]*?)\\n\\}`, "m"));
    assert.ok(m, id);
    for (const t of need) assert.ok(m[1].includes(t + ":"), `${id}: ${t} yo'q`);
  }
});

test("standart geometriya :where() (nol specificity) — aks holda har uslub o'z radiusini bera olmaydi", () => {
  assert.ok(
    /:where\(\[data-style\]\) \{[^}]*--st-r:/.test(css),
    "default --st-r :where() ichida emas (specificity xatosi qaytdi)",
  );
});

test("dashboard (mavjud dizayn) uchun override bloki yo'q", () => {
  assert.ok(!/^\[data-style="dashboard"\] \{/m.test(css));
});
