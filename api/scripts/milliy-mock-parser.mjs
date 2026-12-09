/**
 * milliy-mock (matematika) markdown -> savollar. Sof funksiyalar (REQ-010 / DEF-002 yechimi).
 * Manba formati:
 *   savollar.md : `## A. Y-1 ...` bo'limlar, `### N-savol · Mavzu`, matn, `- A) variant` ...
 *   yechimlar.md: `### N-savol`, yechim matni, `**Javob: C**`; oxirida "Javoblar varag'i" jadvali.
 * Tekshiruvlar (halollik): variantlar soni, javob harfi mavjudligi, yechimdagi javob == varaqdagi javob.
 * Ochiq (O, a/b) savollar joriy modelga sig'maydi (DEF-008) — `unsupported` ro'yxatida qaytariladi, jim tashlanmaydi.
 */

const Q_HEAD = /^###\s+(\d+)-savol(?:\s+·\s+(.+?))?\s*$/;
const OPT = /^-\s+([A-D])\)\s+(.*\S)\s*$/;

/** Markdown jadvalini oddiy qatorlarga aylantiradi (UI jadval ko'rsata olmaydi): "1) X   ·   a) Y". */
export function tableToLines(lines) {
  const out = [];
  let header = true;
  for (const ln of lines) {
    if (!ln.trim().startsWith("|")) {
      out.push(ln);
      continue;
    }
    const cells = ln
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => c.trim());
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) {
      header = false; // ajratuvchi qator
      continue;
    }
    if (header) continue; // sarlavha qatori (Tushuncha | Ifoda) tashlanadi
    out.push(cells.join("   ·   "));
  }
  return out;
}

function splitBlocks(md) {
  const lines = md.split(/\r?\n/);
  const blocks = [];
  let section = "";
  let cur = null;
  for (const ln of lines) {
    const sec = ln.match(/^##\s+(?:([A-Z])\.\s+)?(.+)$/);
    if (sec && !ln.startsWith("###")) {
      section = sec[1] ?? section;
      if (cur) (blocks.push(cur), (cur = null));
      continue;
    }
    const h = ln.match(Q_HEAD);
    if (h) {
      if (cur) blocks.push(cur);
      cur = { n: Number(h[1]), topic: h[2] ?? null, section, lines: [] };
      continue;
    }
    if (cur) cur.lines.push(ln);
  }
  if (cur) blocks.push(cur);
  return blocks;
}

export function parseQuestions(savollarMd) {
  const items = [];
  for (const b of splitBlocks(savollarMd)) {
    const body = b.lines.filter((l) => l.trim() !== "---");
    const options = [];
    const textLines = [];
    for (const l of body) {
      const m = l.match(OPT);
      if (m) options.push({ letter: m[1], text: m[2] });
      else if (options.length === 0) textLines.push(l);
    }
    const text = tableToLines(textLines)
      .join("\n")
      .replace(/^\s+|\s+$/g, "")
      .replace(/\n{3,}/g, "\n\n");
    const isMcq = options.length > 0;
    items.push({
      n: b.n,
      section: b.section,
      topic: b.topic ?? (b.section === "B" ? "Moslashtirish" : null),
      kind: isMcq ? (b.section === "B" ? "Y2" : "Y1") : "O",
      text,
      options,
    });
  }
  return items;
}

export function parseSolutions(yechimlarMd) {
  const blocks = splitBlocks(yechimlarMd);
  const sols = new Map();
  for (const b of blocks) {
    const raw = b.lines.join("\n");
    const ans = raw.match(/\*\*Javob:\s*([A-D])\*\*/);
    const explanation = raw
      .replace(/\*\*Javob:\s*[A-D]\*\*/, "")
      .split("\n")
      .map((l) => l.replace(/\s{2,}$/, "")) // markdown "  " satr uzilishi
      .join("\n")
      .replace(/\n---[\s\S]*$/, "") // keyingi bo'lim ajratgichi
      .trim();
    sols.set(b.n, { letter: ans ? ans[1] : null, explanation });
  }
  // "Javoblar varag'i": `| 1 | C | 16 | B | 31 | A |`
  const key = new Map();
  for (const ln of yechimlarMd.split(/\r?\n/)) {
    if (!ln.trim().startsWith("|")) continue;
    const cells = ln
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => c.trim());
    for (let i = 0; i + 1 < cells.length; i += 2) {
      if (/^\d+$/.test(cells[i]) && /^[A-D]$/.test(cells[i + 1]))
        key.set(Number(cells[i]), cells[i + 1]);
    }
  }
  return { sols, key };
}

/** Yakuniy: import qilinadigan MCQ'lar + validatsiya hisoboti. */
export function buildImport(savollarMd, yechimlarMd) {
  const qs = parseQuestions(savollarMd);
  const { sols, key } = parseSolutions(yechimlarMd);
  const questions = [];
  const unsupported = [];
  const problems = [];
  for (const q of qs) {
    if (q.kind === "O") {
      unsupported.push({ n: q.n, reason: "ochiq (a/b) savol — joriy model qo'llamaydi" });
      continue;
    }
    const sol = sols.get(q.n);
    const k = key.get(q.n);
    if (q.options.length !== 4)
      problems.push(`${q.n}: variantlar soni ${q.options.length} (4 kutilgan)`);
    if (!q.text) problems.push(`${q.n}: savol matni bo'sh`);
    if (!sol || !sol.letter) problems.push(`${q.n}: yechimda javob harfi yo'q`);
    if (!k) problems.push(`${q.n}: javoblar varag'ida yo'q`);
    if (sol?.letter && k && sol.letter !== k)
      problems.push(`${q.n}: yechimdagi javob (${sol.letter}) != varaq (${k})`);
    const letter = sol?.letter ?? k;
    if (letter && !q.options.some((o) => o.letter === letter))
      problems.push(`${q.n}: javob harfi ${letter} variantlarda yo'q`);
    if (sol && !sol.explanation) problems.push(`${q.n}: yechim matni bo'sh`);
    questions.push({
      n: q.n,
      kind: q.kind,
      topic: q.topic,
      text: q.text,
      options: q.options,
      correct: letter ?? null,
      explanation: sol?.explanation ?? null,
    });
  }
  const nums = questions.map((q) => q.n);
  const dup = nums.filter((n, i) => nums.indexOf(n) !== i);
  if (dup.length) problems.push(`takrorlangan savol raqamlari: ${[...new Set(dup)].join(",")}`);
  return { questions, unsupported, problems };
}
