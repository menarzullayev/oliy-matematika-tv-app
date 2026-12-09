// Demo test seed (M1) — bitta bepul demo test, 2 savol, uz tarjima.
const { PrismaClient } = require("@prisma/client");
const { prismaOptions } = require("./client-options.cjs");
const prisma = new PrismaClient(prismaOptions());

async function main() {
  const existing = await prisma.test.count();
  if (existing > 0) {
    console.log("already seeded (tests:", existing, ")");
    return;
  }
  const mod = await prisma.module.create({
    data: {
      category: "school",
      order: 1,
      tier: "free",
      translations: { create: [{ lang: "uz", name: "Demo modul", description: "Sinov moduli" }] },
    },
  });
  const test = await prisma.test.create({
    data: {
      moduleId: mod.id,
      timeLimit: 10,
      tier: "free",
      isDemo: true,
      kind: "test",
      translations: { create: [{ lang: "uz", title: "Demo test", description: "2 savol" }] },
    },
  });
  await prisma.question.create({
    data: {
      testId: test.id,
      type: "single_choice",
      points: 1,
      order: 1,
      translations: { create: [{ lang: "uz", content: "2 + 2 = ?" }] },
      options: {
        create: [
          { order: 1, isCorrect: false, translations: { create: [{ lang: "uz", text: "3" }] } },
          { order: 2, isCorrect: true, translations: { create: [{ lang: "uz", text: "4" }] } },
        ],
      },
    },
  });
  await prisma.question.create({
    data: {
      testId: test.id,
      type: "single_choice",
      points: 1,
      order: 2,
      translations: { create: [{ lang: "uz", content: "O'zbekiston poytaxti?" }] },
      options: {
        create: [
          {
            order: 1,
            isCorrect: true,
            translations: { create: [{ lang: "uz", text: "Toshkent" }] },
          },
          {
            order: 2,
            isCorrect: false,
            translations: { create: [{ lang: "uz", text: "Samarqand" }] },
          },
        ],
      },
    },
  });
  console.log("seeded demo test:", test.id);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
