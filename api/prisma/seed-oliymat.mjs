/**
 * Oliy Matematika TV — MINIMAL seed (eski `seed.mjs` ta'lim-menejerlari mazmunini yaratadi — DEF-002).
 * Faqat: tillar, "Matematika" moduli + mavzular, milliy-mock matematikasidan 35 ta MCQ test, bo'sh to'lov sozlamasi.
 * SOXTA ma'lumot YO'Q: to'lov kartasi/narxlar bo'sh qoladi (admin panelda egasi kiritadi).
 * Idempotent: uz sarlavhasi bo'yicha topadi, mavjud bo'lsa tegmaydi.
 *
 *   DATABASE_URL=file:./oliymat-qa.db node prisma/seed-oliymat.mjs [manba_papka]
 */
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "./client-options.cjs";
import { buildImport } from "../scripts/milliy-mock-parser.mjs";

const SRC = process.argv[2] || "C:/Users/nsn/milliy-mock/fanlar/01-matematika";
const TEST_TITLE = "Matematika — Milliy sertifikat mock (35 savol)";
const prisma = new PrismaClient(prismaOptions());

async function main() {
  const imp = buildImport(
    readFileSync(`${SRC}/savollar.md`, "utf-8"),
    readFileSync(`${SRC}/yechimlar.md`, "utf-8"),
  );
  if (imp.problems.length) {
    console.error("MANBA NUQSONLARI — import to'xtatildi:\n" + imp.problems.join("\n"));
    process.exit(2);
  }

  for (const l of [
    { code: "uz", name: "O'zbekcha", isActive: true, isDefault: true },
    { code: "ru", name: "Русский", isActive: true, isDefault: false },
    { code: "en", name: "English", isActive: true, isDefault: false },
  ])
    await prisma.language.upsert({ where: { code: l.code }, create: l, update: {} });

  let mod = await prisma.module.findFirst({
    where: { isDeleted: false, translations: { some: { lang: "uz", name: "Matematika" } } },
  });
  if (!mod) {
    mod = await prisma.module.create({
      data: {
        category: "math",
        order: 1,
        color: "#2AABEE",
        tier: "free",
        translations: { create: [{ lang: "uz", name: "Matematika" }] },
      },
    });
  }

  const existing = await prisma.test.findFirst({
    where: { isDeleted: false, translations: { some: { lang: "uz", title: TEST_TITLE } } },
  });
  if (existing) {
    console.log(JSON.stringify({ status: "already-imported", testId: existing.id }));
    return;
  }

  // mavzular (manbadagi tartib bo'yicha)
  const topicNames = [...new Set(imp.questions.map((q) => q.topic).filter(Boolean))];
  const topicId = new Map();
  let order = 1;
  for (const name of topicNames) {
    const t = await prisma.topic.create({
      data: { moduleId: mod.id, order: order++, translations: { create: [{ lang: "uz", name }] } },
    });
    topicId.set(name, t.id);
  }

  const test = await prisma.test.create({
    data: {
      moduleId: mod.id,
      timeLimit: 120, // daqiqa (rasmiy amaliyot 45 savol = 150 daq; 35 savolga mutanosib)
      tier: "free",
      kind: "sinov",
      passScore: 60,
      translations: {
        create: [
          {
            lang: "uz",
            title: TEST_TITLE,
            description:
              "milliy-mock: Y-1 (30) + Y-2 (5). Ochiq (a/b) savollar hozircha qo'llanmaydi.",
          },
        ],
      },
    },
  });
  let n = 0;
  for (const q of imp.questions) {
    await prisma.question.create({
      data: {
        testId: test.id,
        topicId: q.topic ? topicId.get(q.topic) : null,
        type: "single_choice",
        points: 1,
        order: ++n,
        translations: { create: [{ lang: "uz", content: q.text, explanation: q.explanation }] },
        options: {
          create: q.options.map((o, i) => ({
            order: i + 1,
            isCorrect: o.letter === q.correct,
            translations: { create: [{ lang: "uz", text: o.text }] },
          })),
        },
      },
    });
  }

  // to'lov sozlamasi: BO'SH (soxta karta/narx yo'q)
  await prisma.paymentSettings.upsert({
    where: { id: "singleton" },
    create: { id: "singleton" },
    update: {},
  });

  console.log(
    JSON.stringify({
      status: "imported",
      testId: test.id,
      questions: n,
      topics: topicNames.length,
      skippedOpen: imp.unsupported.length,
    }),
  );
}

main()
  .catch((e) => {
    console.error("SEED XATO:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
