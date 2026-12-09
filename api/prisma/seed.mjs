// Malaka Pro — original kontent seed (E8: MP-090…094).
// Ta'lim menejmenti domeni: bog'cha + maktab rahbarlari uchun attestatsiya-uslubidagi
// ORIGINAL testlar, simulyatorlar, kurslar/darslar, materiallar, live-test, to'lov sozlamasi.
// uz + ru + en tarjimalar bilan. To'liq IDEMPOTENT: barqaror "slug"lar orqali qidiradi;
// takroriy ishga tushirilsa dublikat yaratmaydi (mavjudni topib o'tkazib yuboradi).
//
// Ishga tushirish (monorepo ildizidan):
//   DATABASE_URL="file:./malakapro.db" node api/prisma/seed.mjs
// Prisma SQLite yo'lini schema joyidan (api/prisma/) hisoblaydi -> jonli DB.

import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "./client-options.cjs";
import { randomUUID } from "crypto";
import { writeFileSync, mkdirSync } from "fs";
import { deflateSync } from "node:zlib";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const prisma = new PrismaClient(prismaOptions());

// [A2] Material fayllari REAL bo'lsin (soxta placeholder emas): seed haqiqiy,
// ochiladigan PDF yozadi. STORAGE_ROOT LocalStorageProvider bilan bir xil hisoblanadi
// (api/prisma/seed.mjs -> api/storage).
const __dirname = dirname(fileURLToPath(import.meta.url));
const STORAGE_ROOT = process.env.STORAGE_ROOT || resolve(__dirname, "../storage");

/** Minimal, to'g'ri xref'li 1-sahifali PDF (ASCII matn). Demo materiallari uchun. */
function makePdf(title, lines) {
  const esc = (s) => String(s).replace(/[\\()]/g, (c) => "\\" + c);
  const rows = [title, "", ...lines];
  let content = "BT\n/F1 18 Tf\n60 790 Td\n";
  content += `(${esc(rows[0])}) Tj\n/F1 12 Tf\n0 -30 TD\n`;
  for (let i = 1; i < rows.length; i++) {
    content += `(${esc(rows[i])}) Tj\nT*\n`;
  }
  content += "ET";

  const objs = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
    `<</Length ${Buffer.byteLength(content, "latin1")}>>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += String(off).padStart(10, "0") + " 00000 n \n";
  }
  pdf += `trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

// ─────────────── Idempotent helper'lar ───────────────
// Tarjima jadvallari uchun qulaylik: {uz,ru,en} -> [{lang,...},...]
const tr = (map, field = "name") =>
  Object.entries(map).map(([lang, value]) =>
    typeof value === "string" ? { lang, [field]: value } : { lang, ...value },
  );

let created = {
  modules: 0,
  tests: 0,
  questions: 0,
  simulators: 0,
  situations: 0,
  courses: 0,
  lessons: 0,
  materialModules: 0,
  materialTopics: 0,
  materialFiles: 0,
  liveTests: 0,
  paymentSettings: 0,
};

// ─────────────── 1) MODULLAR (taksonomiya) ───────────────
// Testlar/kurslar shu modullarga bog'lanadi. Barqaror qidiruv: (category, order).
async function upsertModule(category, order, color, tier, translations) {
  const uzName = translations.uz.name ?? translations.uz;
  const existing = await prisma.module.findFirst({
    where: { isDeleted: false, translations: { some: { lang: "uz", name: uzName } } },
    include: { translations: true },
  });
  if (existing) return existing;
  created.modules++;
  return prisma.module.create({
    data: { category, order, color, tier, translations: { create: tr(translations) } },
    include: { translations: true },
  });
}

// ─────────────── 2) TEST (savol+variant) ───────────────
// slug'ni birinchi uz sarlavhasi orqali topamiz (test_translations.title).
async function upsertTest({ moduleId, timeLimit, tier, isDemo, kind, translations, questions }) {
  const uzTitle = translations.uz.title ?? translations.uz;
  const existing = await prisma.test.findFirst({
    where: { isDeleted: false, translations: { some: { lang: "uz", title: uzTitle } } },
  });
  if (existing) return existing;
  created.tests++;
  const test = await prisma.test.create({
    data: {
      ...(moduleId ? { module: { connect: { id: moduleId } } } : {}),
      timeLimit,
      tier,
      isDemo: !!isDemo,
      kind,
      translations: { create: tr(translations, "title") },
    },
  });
  let qOrder = 1;
  for (const q of questions) {
    created.questions++;
    await prisma.question.create({
      data: {
        test: { connect: { id: test.id } },
        type: "single_choice",
        points: 1,
        order: qOrder++,
        translations: { create: tr(q.text, "content") },
        options: {
          create: q.options.map((o, i) => ({
            order: i + 1,
            isCorrect: !!o.correct,
            translations: { create: tr(o.text, "text") },
          })),
        },
      },
    });
  }
  return test;
}

// ─────────────── 3) SIMULYATOR ───────────────
async function upsertSimulator({
  moduleId,
  order,
  tier,
  isDemo,
  passPercent,
  color,
  stats,
  ranks,
  mode,
  archetypes,
  translations,
  situations,
}) {
  const uzName = translations.uz.name ?? translations.uz;
  const existing = await prisma.simulator.findFirst({
    where: { isDeleted: false, translations: { some: { lang: "uz", name: uzName } } },
  });
  if (existing) return existing;
  created.simulators++;
  const sim = await prisma.simulator.create({
    data: {
      ...(moduleId ? { module: { connect: { id: moduleId } } } : {}),
      order,
      tier,
      isDemo: !!isDemo,
      passPercent,
      color,
      stats: JSON.stringify(stats),
      ranks: JSON.stringify(ranks ?? []),
      ...(mode ? { mode } : {}),
      archetypes: JSON.stringify(archetypes ?? []),
      translations: { create: tr(translations, "name") },
    },
  });
  let sOrder = 1;
  for (const st of situations) {
    created.situations++;
    await prisma.situation.create({
      data: {
        simulator: { connect: { id: sim.id } },
        order: sOrder++,
        translations: { create: tr(st.text, "content") },
        choices: {
          create: st.choices.map((c, i) => ({
            order: i + 1,
            statEffects: JSON.stringify(c.effects ?? {}),
            translations: { create: tr(c.text, "text") },
          })),
        },
      },
    });
  }
  return sim;
}

// ─────────────── 4) SIMULATOR MODULE (simulyator taksonomiyasi) ───────────────
async function upsertSimulatorModule(category, order, tier, translations) {
  const uzName = translations.uz.name ?? translations.uz;
  const existing = await prisma.simulatorModule.findFirst({
    where: { isDeleted: false, translations: { some: { lang: "uz", name: uzName } } },
  });
  if (existing) return existing;
  return prisma.simulatorModule.create({
    data: { category, order, tier, translations: { create: tr(translations) } },
  });
}

// ─────────────── 5) KURS + DARS ───────────────
async function upsertCourse({
  moduleId,
  category,
  order,
  tier,
  isPremium,
  isDemo,
  translations,
  lessons,
}) {
  const uzTitle = translations.uz.title ?? translations.uz;
  const existing = await prisma.course.findFirst({
    where: { isDeleted: false, translations: { some: { lang: "uz", title: uzTitle } } },
  });
  if (existing) return existing;
  created.courses++;
  const course = await prisma.course.create({
    data: {
      ...(moduleId ? { module: { connect: { id: moduleId } } } : {}),
      category,
      order,
      tier,
      isPremium: !!isPremium,
      isDemo: !!isDemo,
      translations: { create: tr(translations, "title") },
    },
  });
  let lOrder = 1;
  for (const l of lessons) {
    created.lessons++;
    await prisma.lesson.create({
      data: {
        course: { connect: { id: course.id } },
        order: lOrder++,
        tier: l.tier ?? tier,
        translations: { create: tr(l.text, "title") }, // title+body ikkisi ham beriladi
      },
    });
  }
  return course;
}

// Real, ochiladigan PNG (8-bit RGB) — rasm darslik namunasi uchun (uydirma emas).
const CRC_TABLE = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function makePng(w = 480, h = 270, rgb = [139, 92, 246]) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  let p = 0;
  for (let y = 0; y < h; y++) {
    raw[p++] = 0; // filter baytи (None)
    for (let x = 0; x < w; x++) {
      raw[p++] = Math.min(255, rgb[0] + Math.floor((x / w) * 50));
      raw[p++] = Math.min(255, rgb[1] + Math.floor((y / h) * 50));
      raw[p++] = rgb[2];
    }
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ─────────────── 6) MATERIAL MODULE + TOPIC + FILE ───────────────
async function upsertMaterialModule({ category, order, tier, isPremium, translations, topics }) {
  const uzName = translations.uz.name ?? translations.uz;
  const existing = await prisma.materialModule.findFirst({
    where: { isDeleted: false, translations: { some: { lang: "uz", name: uzName } } },
  });
  if (existing) return existing;
  created.materialModules++;
  const mod = await prisma.materialModule.create({
    data: {
      category,
      order,
      tier,
      isPremium: !!isPremium,
      translations: { create: tr(translations) },
    },
  });
  let tOrder = 1;
  for (const t of topics) {
    created.materialTopics++;
    const topic = await prisma.materialTopic.create({
      data: {
        module: { connect: { id: mod.id } },
        order: tOrder++,
        translations: { create: tr(t.name) },
      },
    });
    let fOrder = 1;
    for (const f of t.files ?? []) {
      created.materialFiles++;
      // [A2] Real, ochiladigan fayl yozamiz — metadata fizik fayldan (uydirma emas).
      const fileId = randomUUID();
      const ftype = f.type ?? "pdf";
      const uzName = f.name.uz?.name ?? f.name.uz ?? "Malaka Pro materiali";
      let bytes, ext, mime;
      if (ftype === "image") {
        bytes = makePng();
        ext = "png";
        mime = "image/png";
      } else {
        bytes = makePdf(uzName, f.body ?? ["Malaka Pro — namuna material hujjati."]);
        ext = "pdf";
        mime = "application/pdf";
      }
      const key = `${topic.id}/${fileId}.${ext}`;
      const dest = join(STORAGE_ROOT, key);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes);
      await prisma.materialFile.create({
        data: {
          id: fileId,
          topic: { connect: { id: topic.id } },
          type: ftype,
          storageKey: key,
          sizeBytes: bytes.length,
          mimeType: mime,
          order: fOrder++,
          translations: { create: tr(f.name) },
        },
      });
    }
  }
  return mod;
}

// ─────────────── 7) LIVE TEST ───────────────
async function upsertLiveTest({ questionIds, timeLimitMinutes, basePoints, tier, translations }) {
  const uzName = translations.uz.name ?? translations.uz;
  const existing = await prisma.liveTest.findFirst({
    where: { isDeleted: false, translations: { some: { lang: "uz", name: uzName } } },
  });
  if (existing) return existing;
  created.liveTests++;
  return prisma.liveTest.create({
    data: {
      questionIds: JSON.stringify(questionIds),
      timeLimitMinutes,
      basePoints,
      tier,
      translations: { create: tr(translations) },
    },
  });
}

// ─────────────── MAIN ───────────────
async function main() {
  console.log("Malaka Pro kontent seed boshlandi…");

  // ===== Languages (agar bo'sh bo'lsa) =====
  const langs = [
    { code: "uz", name: "O'zbekcha", isActive: true, isDefault: true },
    { code: "ru", name: "Русский", isActive: true, isDefault: false },
    { code: "en", name: "English", isActive: true, isDefault: false },
  ];
  for (const l of langs) {
    await prisma.language.upsert({ where: { code: l.code }, create: l, update: {} });
  }

  // ===== MODULLAR =====
  const modKgLeadership = await upsertModule("kindergarten", 1, "#16a34a", "free", {
    uz: {
      name: "Bog'cha rahbariyati",
      description: "Maktabgacha ta'lim tashkilotini boshqarish asoslari.",
    },
    ru: {
      name: "Руководство детским садом",
      description: "Основы управления дошкольной образовательной организацией.",
    },
    en: {
      name: "Kindergarten Leadership",
      description: "Fundamentals of managing a preschool education organization.",
    },
  });
  const modKgPedagogy = await upsertModule("kindergarten", 2, "#0ea5e9", "free", {
    uz: {
      name: "Erta rivojlanish pedagogikasi",
      description: "Bola rivojlanishi va tarbiya jarayonini tashkil etish.",
    },
    ru: {
      name: "Педагогика раннего развития",
      description: "Организация процесса развития и воспитания ребёнка.",
    },
    en: {
      name: "Early Development Pedagogy",
      description: "Organizing the child development and upbringing process.",
    },
  });
  const modSchoolMgmt = await upsertModule("school", 3, "#f59e0b", "free", {
    uz: {
      name: "Maktab menejmenti",
      description: "Umumta'lim maktabini strategik va operativ boshqarish.",
    },
    ru: {
      name: "Школьный менеджмент",
      description: "Стратегическое и оперативное управление общеобразовательной школой.",
    },
    en: {
      name: "School Management",
      description: "Strategic and operational management of a secondary school.",
    },
  });
  const modSchoolQuality = await upsertModule("school", 4, "#8b5cf6", "standart", {
    uz: {
      name: "Ta'lim sifati va monitoring",
      description: "Ta'lim sifatini baholash, tahlil va yaxshilash tizimlari.",
    },
    ru: {
      name: "Качество образования и мониторинг",
      description: "Системы оценки, анализа и повышения качества образования.",
    },
    en: {
      name: "Education Quality & Monitoring",
      description: "Systems for assessing, analyzing and improving education quality.",
    },
  });

  // ===== TESTLAR (4 ta, attestatsiya-uslubi) =====
  // T1 — Maktab rahbari attestatsiyasi (6 savol)
  const t1 = await upsertTest({
    moduleId: modSchoolMgmt.id,
    order: 1,
    timeLimit: 15,
    tier: "free",
    isDemo: true,
    kind: "attestatsiya",
    translations: {
      uz: {
        title: "Maktab rahbari attestatsiyasi — asosiy blok",
        description: "Rahbarlik kompetensiyalari bo'yicha 6 savol.",
      },
      ru: {
        title: "Аттестация директора школы — базовый блок",
        description: "6 вопросов по управленческим компетенциям.",
      },
      en: {
        title: "School Principal Attestation — core block",
        description: "6 questions on leadership competencies.",
      },
    },
    questions: [
      {
        text: {
          uz: "Maktab rivojlanish dasturini ishlab chiqishda birinchi qadam nima?",
          ru: "Каков первый шаг при разработке программы развития школы?",
          en: "What is the first step in developing a school development program?",
        },
        options: [
          {
            text: {
              uz: "Joriy holatni SWOT-tahlil qilish",
              ru: "SWOT-анализ текущего состояния",
              en: "SWOT analysis of the current state",
            },
            correct: true,
          },
          {
            text: {
              uz: "Darhol yangi bino qurish",
              ru: "Немедленно строить новое здание",
              en: "Immediately build a new building",
            },
          },
          {
            text: {
              uz: "Barcha o'qituvchilarni almashtirish",
              ru: "Заменить всех учителей",
              en: "Replace all teachers",
            },
          },
          {
            text: {
              uz: "Faqat moliyaviy hisobotni ko'rib chiqish",
              ru: "Рассмотреть только финансовый отчёт",
              en: "Review only the financial report",
            },
          },
        ],
      },
      {
        text: {
          uz: "Delegatsiya (vakolat berish) rahbar uchun nimani ta'minlaydi?",
          ru: "Что обеспечивает делегирование полномочий руководителю?",
          en: "What does delegation provide for a leader?",
        },
        options: [
          {
            text: {
              uz: "Jamoa salohiyatini rivojlantirish va yukni taqsimlash",
              ru: "Развитие потенциала команды и распределение нагрузки",
              en: "Developing team capacity and distributing workload",
            },
            correct: true,
          },
          {
            text: {
              uz: "Mas'uliyatdan butunlay voz kechish",
              ru: "Полный отказ от ответственности",
              en: "Complete abdication of responsibility",
            },
          },
          {
            text: {
              uz: "Nazoratni to'liq yo'qotish",
              ru: "Полная потеря контроля",
              en: "Total loss of control",
            },
          },
          {
            text: {
              uz: "Xarajatlarni oshirish",
              ru: "Увеличение расходов",
              en: "Increasing costs",
            },
          },
        ],
      },
      {
        text: {
          uz: "Konstruktiv teskari aloqa (feedback) qanday bo'lishi kerak?",
          ru: "Какой должна быть конструктивная обратная связь?",
          en: "What should constructive feedback be like?",
        },
        options: [
          {
            text: {
              uz: "Aniq xatti-harakatga qaratilgan, o'z vaqtida va rivojlantiruvchi",
              ru: "Направленной на конкретное действие, своевременной и развивающей",
              en: "Focused on specific behavior, timely and developmental",
            },
            correct: true,
          },
          {
            text: {
              uz: "Faqat shaxsga qaratilgan va umumiy",
              ru: "Направленной на личность и общей",
              en: "Personal and generic",
            },
          },
          {
            text: {
              uz: "Ommaviy tanbeh shaklida",
              ru: "В форме публичного выговора",
              en: "As a public reprimand",
            },
          },
          {
            text: {
              uz: "Yiliga bir marta beriladigan",
              ru: "Даваемой раз в год",
              en: "Given once a year",
            },
          },
        ],
      },
      {
        text: {
          uz: "Ta'lim tashkilotida ichki nazorat asosan nimaga xizmat qiladi?",
          ru: "Чему главным образом служит внутренний контроль в образовательной организации?",
          en: "What does internal control in an education organization mainly serve?",
        },
        options: [
          {
            text: {
              uz: "Ta'lim sifatini oshirish va kamchiliklarni bartaraf etish",
              ru: "Повышению качества образования и устранению недостатков",
              en: "Improving education quality and eliminating shortcomings",
            },
            correct: true,
          },
          {
            text: { uz: "Xodimlarni jazolash", ru: "Наказанию сотрудников", en: "Punishing staff" },
          },
          {
            text: {
              uz: "Qog'ozbozlikni ko'paytirish",
              ru: "Увеличению бумажной работы",
              en: "Increasing paperwork",
            },
          },
          {
            text: {
              uz: "Rahbar obro'sini oshirish",
              ru: "Повышению авторитета руководителя",
              en: "Boosting the leader's authority",
            },
          },
        ],
      },
      {
        text: {
          uz: "Nizoli vaziyatda rahbarning eng samarali birinchi harakati qaysi?",
          ru: "Какое первое действие руководителя наиболее эффективно в конфликтной ситуации?",
          en: "What is a leader's most effective first action in a conflict?",
        },
        options: [
          {
            text: {
              uz: "Faol tinglash va tomonlar manfaatini aniqlash",
              ru: "Активное слушание и выявление интересов сторон",
              en: "Active listening and identifying parties' interests",
            },
            correct: true,
          },
          {
            text: {
              uz: "Bir tomonni darhol ayblash",
              ru: "Немедленно обвинить одну сторону",
              en: "Immediately blame one side",
            },
          },
          {
            text: {
              uz: "Nizoni e'tiborsiz qoldirish",
              ru: "Игнорировать конфликт",
              en: "Ignore the conflict",
            },
          },
          {
            text: {
              uz: "Buyruq bilan bostirish",
              ru: "Подавить приказом",
              en: "Suppress it with an order",
            },
          },
        ],
      },
      {
        text: {
          uz: "SMART maqsad mezonlariga qaysi biri kirmaydi?",
          ru: "Какой критерий НЕ относится к SMART-целям?",
          en: "Which criterion does NOT belong to SMART goals?",
        },
        options: [
          {
            text: { uz: "Noaniq (Ambiguous)", ru: "Неопределённая (Ambiguous)", en: "Ambiguous" },
            correct: true,
          },
          {
            text: {
              uz: "O'lchanadigan (Measurable)",
              ru: "Измеримая (Measurable)",
              en: "Measurable",
            },
          },
          {
            text: {
              uz: "Erishsa bo'ladigan (Achievable)",
              ru: "Достижимая (Achievable)",
              en: "Achievable",
            },
          },
          {
            text: {
              uz: "Vaqt bilan chegaralangan (Time-bound)",
              ru: "Ограниченная по времени (Time-bound)",
              en: "Time-bound",
            },
          },
        ],
      },
    ],
  });

  // T2 — Bog'cha metodisti (5 savol)
  await upsertTest({
    moduleId: modKgLeadership.id,
    order: 1,
    timeLimit: 12,
    tier: "free",
    kind: "test",
    translations: {
      uz: {
        title: "Bog'cha metodisti bilimi",
        description: "Maktabgacha ta'lim metodikasi bo'yicha 5 savol.",
      },
      ru: {
        title: "Знания методиста детского сада",
        description: "5 вопросов по методике дошкольного образования.",
      },
      en: {
        title: "Kindergarten Methodologist Knowledge",
        description: "5 questions on preschool education methodology.",
      },
    },
    questions: [
      {
        text: {
          uz: "Maktabgacha yoshda o'yin faoliyatining asosiy roli nimada?",
          ru: "В чём основная роль игровой деятельности в дошкольном возрасте?",
          en: "What is the main role of play activity in preschool age?",
        },
        options: [
          {
            text: {
              uz: "Bilim, ijtimoiy ko'nikma va tafakkurni rivojlantiruvchi yetakchi faoliyat",
              ru: "Ведущая деятельность, развивающая знания, социальные навыки и мышление",
              en: "The leading activity that develops knowledge, social skills and thinking",
            },
            correct: true,
          },
          {
            text: {
              uz: "Faqat bo'sh vaqtni o'tkazish",
              ru: "Просто времяпрепровождение",
              en: "Just passing time",
            },
          },
          {
            text: {
              uz: "O'quv rejasiga aloqasi yo'q",
              ru: "Не связана с учебным планом",
              en: "Unrelated to the curriculum",
            },
          },
          {
            text: {
              uz: "Faqat kattalar ko'ngli uchun",
              ru: "Только для развлечения взрослых",
              en: "Only for adults' amusement",
            },
          },
        ],
      },
      {
        text: {
          uz: "Rivojlantiruvchi predmetli-fazoviy muhit qanday bo'lishi kerak?",
          ru: "Какой должна быть развивающая предметно-пространственная среда?",
          en: "What should a developing subject-spatial environment be like?",
        },
        options: [
          {
            text: {
              uz: "Xavfsiz, moslashuvchan, boy va bolaga mos",
              ru: "Безопасной, вариативной, насыщенной и доступной ребёнку",
              en: "Safe, flexible, rich and accessible to the child",
            },
            correct: true,
          },
          {
            text: {
              uz: "Bir xil va o'zgarmas",
              ru: "Однообразной и неизменной",
              en: "Monotonous and fixed",
            },
          },
          {
            text: {
              uz: "Faqat qimmat o'yinchoqlardan iborat",
              ru: "Состоящей только из дорогих игрушек",
              en: "Consisting only of expensive toys",
            },
          },
          {
            text: { uz: "Bolalar uchun yopiq", ru: "Закрытой для детей", en: "Closed to children" },
          },
        ],
      },
      {
        text: {
          uz: "Bola rivojlanishini kuzatishda pedagogik diagnostikaning maqsadi nima?",
          ru: "Какова цель педагогической диагностики при наблюдении за развитием ребёнка?",
          en: "What is the purpose of pedagogical diagnostics in observing a child's development?",
        },
        options: [
          {
            text: {
              uz: "Individual yondashuvni tanlash uchun rivojlanishni baholash",
              ru: "Оценка развития для выбора индивидуального подхода",
              en: "Assessing development to choose an individual approach",
            },
            correct: true,
          },
          {
            text: {
              uz: "Bolalarni reyting bo'yicha saralash",
              ru: "Ранжирование детей по рейтингу",
              en: "Ranking children by score",
            },
          },
          {
            text: {
              uz: "Ota-onalarni ogohlantirish",
              ru: "Предупреждение родителей",
              en: "Warning parents",
            },
          },
          {
            text: { uz: "Guruhni qisqartirish", ru: "Сокращение группы", en: "Reducing the group" },
          },
        ],
      },
      {
        text: {
          uz: "Ota-onalar bilan hamkorlikning eng samarali shakli qaysi?",
          ru: "Какая форма сотрудничества с родителями наиболее эффективна?",
          en: "Which form of cooperation with parents is most effective?",
        },
        options: [
          {
            text: {
              uz: "Muntazam ikki tomonlama muloqot va birgalikda faoliyat",
              ru: "Регулярный двусторонний диалог и совместная деятельность",
              en: "Regular two-way dialogue and joint activities",
            },
            correct: true,
          },
          {
            text: {
              uz: "Faqat yig'ilishда e'lon o'qish",
              ru: "Только зачитывание объявлений на собрании",
              en: "Only reading announcements at meetings",
            },
          },
          {
            text: {
              uz: "Aloqani minimallashtirish",
              ru: "Минимизация контактов",
              en: "Minimizing contact",
            },
          },
          {
            text: {
              uz: "Faqat muammo bo'lganda chaqirish",
              ru: "Вызов только при проблемах",
              en: "Calling only when problems arise",
            },
          },
        ],
      },
      {
        text: {
          uz: "Inklyuziv ta'lim printsipi nimani anglatadi?",
          ru: "Что означает принцип инклюзивного образования?",
          en: "What does the principle of inclusive education mean?",
        },
        options: [
          {
            text: {
              uz: "Har bir bola, jumladan alohida ehtiyojlilar uchun teng imkoniyat",
              ru: "Равные возможности для каждого ребёнка, включая детей с особыми потребностями",
              en: "Equal opportunities for every child, including those with special needs",
            },
            correct: true,
          },
          {
            text: {
              uz: "Faqat iqtidorli bolalar bilan ishlash",
              ru: "Работа только с одарёнными детьми",
              en: "Working only with gifted children",
            },
          },
          {
            text: {
              uz: "Bolalarni ajratib o'qitish",
              ru: "Раздельное обучение детей",
              en: "Segregated education",
            },
          },
          {
            text: {
              uz: "Standart dasturni o'zgartirmaslik",
              ru: "Неизменность стандартной программы",
              en: "Keeping the standard program unchanged",
            },
          },
        ],
      },
    ],
  });

  // T3 — Ta'lim huquqi va me'yoriy hujjatlar (5 savol)
  await upsertTest({
    moduleId: modSchoolMgmt.id,
    order: 2,
    timeLimit: 12,
    tier: "standart",
    kind: "sinov",
    translations: {
      uz: {
        title: "Ta'lim menejerining huquqiy savodxonligi",
        description: "Me'yoriy-huquqiy asoslar bo'yicha 5 savol.",
      },
      ru: {
        title: "Правовая грамотность менеджера образования",
        description: "5 вопросов по нормативно-правовым основам.",
      },
      en: {
        title: "Education Manager's Legal Literacy",
        description: "5 questions on the regulatory framework.",
      },
    },
    questions: [
      {
        text: {
          uz: "Ichki mehnat tartibi qoidalari asosan nimani tartibga soladi?",
          ru: "Что в основном регулируют правила внутреннего трудового распорядка?",
          en: "What do internal labor regulations mainly govern?",
        },
        options: [
          {
            text: {
              uz: "Xodimlarning ish vaqti, majburiyatlari va intizom masalalari",
              ru: "Рабочее время, обязанности и вопросы дисциплины сотрудников",
              en: "Employees' working hours, duties and discipline matters",
            },
            correct: true,
          },
          {
            text: {
              uz: "Faqat ta'til jadvalini",
              ru: "Только график отпусков",
              en: "Only the vacation schedule",
            },
          },
          {
            text: {
              uz: "Binoning arxitekturasini",
              ru: "Архитектуру здания",
              en: "The building's architecture",
            },
          },
          { text: { uz: "O'quvchilar bahosini", ru: "Оценки учащихся", en: "Students' grades" } },
        ],
      },
      {
        text: {
          uz: "Rahbar buyrug'i qonun hujjatiga zid bo'lsa, u qanday kuchga ega?",
          ru: "Какую силу имеет приказ руководителя, противоречащий закону?",
          en: "What force does a leader's order that contradicts the law have?",
        },
        options: [
          {
            text: {
              uz: "Yuridik kuchga ega emas va ijro etilmaydi",
              ru: "Не имеет юридической силы и не подлежит исполнению",
              en: "Has no legal force and must not be executed",
            },
            correct: true,
          },
          { text: { uz: "To'liq majburiy", ru: "Полностью обязателен", en: "Fully binding" } },
          {
            text: {
              uz: "Faqat yozma bo'lsa amal qiladi",
              ru: "Действует только в письменном виде",
              en: "Valid only if written",
            },
          },
          {
            text: {
              uz: "Kelasi yildan kuchga kiradi",
              ru: "Вступает в силу со следующего года",
              en: "Takes effect next year",
            },
          },
        ],
      },
      {
        text: {
          uz: "Shaxsiy ma'lumotlarni (o'quvchi/xodim) qayta ishlashda asosiy talab nima?",
          ru: "Каково основное требование при обработке персональных данных (ученика/сотрудника)?",
          en: "What is the main requirement when processing personal data (student/staff)?",
        },
        options: [
          {
            text: {
              uz: "Maqsadga muvofiqlik, roziligi va maxfiylikni ta'minlash",
              ru: "Целесообразность, согласие и обеспечение конфиденциальности",
              en: "Legitimacy of purpose, consent and confidentiality",
            },
            correct: true,
          },
          {
            text: {
              uz: "Har kimga ochiq e'lon qilish",
              ru: "Открытое обнародование для всех",
              en: "Open publication to everyone",
            },
          },
          {
            text: {
              uz: "Cheksiz muddat saqlash",
              ru: "Бессрочное хранение",
              en: "Indefinite retention",
            },
          },
          {
            text: {
              uz: "Uchinchi shaxsga sotish",
              ru: "Продажа третьим лицам",
              en: "Selling to third parties",
            },
          },
        ],
      },
      {
        text: {
          uz: "Xodimga intizomiy jazo qo'llashdan oldin nima talab qilinadi?",
          ru: "Что требуется до применения дисциплинарного взыскания к сотруднику?",
          en: "What is required before imposing a disciplinary sanction on an employee?",
        },
        options: [
          {
            text: {
              uz: "Yozma tushuntirish talab qilish va faktni tekshirish",
              ru: "Затребовать письменное объяснение и проверить факт",
              en: "Requesting a written explanation and verifying the fact",
            },
            correct: true,
          },
          {
            text: {
              uz: "Darhol ishdan bo'shatish",
              ru: "Немедленное увольнение",
              en: "Immediate dismissal",
            },
          },
          { text: { uz: "Ommaviy e'lon", ru: "Публичное объявление", en: "Public announcement" } },
          {
            text: {
              uz: "Hech qanday hujjatsiz",
              ru: "Без каких-либо документов",
              en: "Without any documents",
            },
          },
        ],
      },
      {
        text: {
          uz: "Davlat ta'lim standarti (DTS) asosan nimani belgilaydi?",
          ru: "Что в основном устанавливает государственный образовательный стандарт (ГОС)?",
          en: "What does the State Education Standard mainly define?",
        },
        options: [
          {
            text: {
              uz: "Ta'lim mazmuni, natijalari va sifatiga qo'yiladigan minimal talablar",
              ru: "Минимальные требования к содержанию, результатам и качеству образования",
              en: "Minimum requirements for education content, outcomes and quality",
            },
            correct: true,
          },
          {
            text: {
              uz: "Maktab devorlari rangini",
              ru: "Цвет стен школы",
              en: "The color of school walls",
            },
          },
          {
            text: {
              uz: "Darslarning tanaffus musiqasini",
              ru: "Музыку на переменах",
              en: "The break-time music",
            },
          },
          {
            text: {
              uz: "Faqat direktor maoshini",
              ru: "Только зарплату директора",
              en: "Only the principal's salary",
            },
          },
        ],
      },
    ],
  });

  // T4 — Ta'lim sifati va tahlil (6 savol, pro)
  await upsertTest({
    moduleId: modSchoolQuality.id,
    order: 1,
    timeLimit: 18,
    tier: "pro",
    kind: "max20",
    translations: {
      uz: {
        title: "Ta'lim sifatini boshqarish (ilg'or)",
        description: "Sifat monitoringi va ma'lumotga asoslangan qaror bo'yicha 6 savol.",
      },
      ru: {
        title: "Управление качеством образования (продвинутый)",
        description: "6 вопросов по мониторингу качества и решениям на основе данных.",
      },
      en: {
        title: "Education Quality Management (advanced)",
        description: "6 questions on quality monitoring and data-driven decisions.",
      },
    },
    questions: [
      {
        text: {
          uz: "PDCA (Reja-Bajar-Tekshir-Harakat) sikli sifat boshqaruvida nimani ta'minlaydi?",
          ru: "Что обеспечивает цикл PDCA (Планируй-Делай-Проверяй-Действуй) в управлении качеством?",
          en: "What does the PDCA (Plan-Do-Check-Act) cycle ensure in quality management?",
        },
        options: [
          {
            text: {
              uz: "Uzluksiz yaxshilanish va tizimli takomillashtirish",
              ru: "Непрерывное улучшение и системное совершенствование",
              en: "Continuous improvement and systematic refinement",
            },
            correct: true,
          },
          {
            text: {
              uz: "Bir martalik tekshiruv",
              ru: "Разовую проверку",
              en: "A one-time inspection",
            },
          },
          { text: { uz: "Xarajatlarni yashirish", ru: "Сокрытие расходов", en: "Hiding costs" } },
          {
            text: {
              uz: "Hisobotni to'xtatish",
              ru: "Прекращение отчётности",
              en: "Stopping reporting",
            },
          },
        ],
      },
      {
        text: {
          uz: "Ta'lim sifatini baholashda \"qo'shilgan qiymat\" (value-added) yondashuvi nimani o'lchaydi?",
          ru: "Что измеряет подход «добавленной стоимости» (value-added) при оценке качества образования?",
          en: "What does the 'value-added' approach measure in education quality assessment?",
        },
        options: [
          {
            text: {
              uz: "O'quvchining boshlang'ich darajaga nisbatan haqiqiy o'sishini",
              ru: "Реальный прогресс ученика относительно начального уровня",
              en: "The student's real progress relative to their starting level",
            },
            correct: true,
          },
          {
            text: {
              uz: "Faqat yakuniy imtihon balini",
              ru: "Только итоговый балл экзамена",
              en: "Only the final exam score",
            },
          },
          { text: { uz: "Maktab byudjetini", ru: "Бюджет школы", en: "The school budget" } },
          {
            text: {
              uz: "O'qituvchilar sonini",
              ru: "Число учителей",
              en: "The number of teachers",
            },
          },
        ],
      },
      {
        text: {
          uz: "Ma'lumotga asoslangan qaror qabul qilish uchun birinchi navbatda nima kerak?",
          ru: "Что прежде всего необходимо для принятия решений на основе данных?",
          en: "What is first needed for data-driven decision making?",
        },
        options: [
          {
            text: {
              uz: "Ishonchli, to'liq va o'z vaqtidagi ma'lumotlarni yig'ish",
              ru: "Сбор достоверных, полных и своевременных данных",
              en: "Collecting reliable, complete and timely data",
            },
            correct: true,
          },
          {
            text: {
              uz: "Rahbarning kayfiyati",
              ru: "Настроение руководителя",
              en: "The leader's mood",
            },
          },
          { text: { uz: "Tasodifiy taxminlar", ru: "Случайные догадки", en: "Random guesses" } },
          {
            text: {
              uz: "Boshqa maktabni ko'chirish",
              ru: "Копирование другой школы",
              en: "Copying another school",
            },
          },
        ],
      },
      {
        text: {
          uz: "O'qituvchilar professional rivojlanishining eng samarali modeli qaysi?",
          ru: "Какая модель профессионального развития учителей наиболее эффективна?",
          en: "Which teacher professional development model is most effective?",
        },
        options: [
          {
            text: {
              uz: "Amaliyotga bog'langan, uzluksiz va hamkorlikdagi o'rganish",
              ru: "Практико-ориентированное, непрерывное и совместное обучение",
              en: "Practice-linked, continuous and collaborative learning",
            },
            correct: true,
          },
          {
            text: {
              uz: "Yiliga bir marta ma'ruza",
              ru: "Одна лекция в год",
              en: "A single lecture per year",
            },
          },
          {
            text: {
              uz: "Faqat sertifikat yig'ish",
              ru: "Только сбор сертификатов",
              en: "Just collecting certificates",
            },
          },
          {
            text: {
              uz: "Hech qanday o'qishsiz",
              ru: "Без какого-либо обучения",
              en: "No training at all",
            },
          },
        ],
      },
      {
        text: {
          uz: "Benchmarking (etalonli taqqoslash) sifat boshqaruvida nima uchun ishlatiladi?",
          ru: "Для чего используется бенчмаркинг (эталонное сравнение) в управлении качеством?",
          en: "Why is benchmarking used in quality management?",
        },
        options: [
          {
            text: {
              uz: "Ilg'or tajribalarni aniqlash va o'zini takomillashtirish uchun",
              ru: "Для выявления лучших практик и самосовершенствования",
              en: "To identify best practices and improve oneself",
            },
            correct: true,
          },
          {
            text: {
              uz: "Boshqalarni tanqid qilish uchun",
              ru: "Для критики других",
              en: "To criticize others",
            },
          },
          {
            text: {
              uz: "Reytingda birinchi bo'lish uchun aldash",
              ru: "Обман ради первого места в рейтинге",
              en: "Cheating to be first in ranking",
            },
          },
          {
            text: {
              uz: "Ma'lumotni yashirish uchun",
              ru: "Для сокрытия данных",
              en: "To hide data",
            },
          },
        ],
      },
      {
        text: {
          uz: "Ichki sifat monitoringi natijalari birinchi navbatda kimga xizmat qilishi kerak?",
          ru: "Кому в первую очередь должны служить результаты внутреннего мониторинга качества?",
          en: "Whom should internal quality monitoring results primarily serve?",
        },
        options: [
          {
            text: {
              uz: "Maktabning o'ziga — yaxshilanish uchun qaror qabul qilishga",
              ru: "Самой школе — для принятия решений об улучшении",
              en: "The school itself — to make improvement decisions",
            },
            correct: true,
          },
          {
            text: {
              uz: "Faqat yuqori tashkilotga hisobot uchun",
              ru: "Только вышестоящей организации для отчёта",
              en: "Only the higher authority for reporting",
            },
          },
          {
            text: {
              uz: "Xodimlarni qo'rqitish uchun",
              ru: "Для запугивания сотрудников",
              en: "To intimidate staff",
            },
          },
          { text: { uz: "Hech kimga", ru: "Никому", en: "No one" } },
        ],
      },
    ],
  });

  // ===== SIMULYATORLAR =====
  const simModKg = await upsertSimulatorModule("kindergarten", 1, "free", {
    uz: {
      name: "Bog'cha boshqaruvi (simulyator)",
      description: "Bog'cha mudirasi rolidagi qarorlar.",
    },
    ru: {
      name: "Управление детсадом (симулятор)",
      description: "Решения в роли заведующей детсадом.",
    },
    en: {
      name: "Kindergarten Management (simulator)",
      description: "Decisions in the role of a kindergarten head.",
    },
  });
  const simModSchool = await upsertSimulatorModule("school", 1, "standart", {
    uz: { name: "Direktor kuni (simulyator)", description: "Maktab direktori rolidagi qarorlar." },
    ru: { name: "День директора (симулятор)", description: "Решения в роли директора школы." },
    en: {
      name: "Principal's Day (simulator)",
      description: "Decisions in the role of a school principal.",
    },
  });

  // S1 — Direktor kuni (school)
  await upsertSimulator({
    moduleId: simModSchool.id,
    order: 1,
    tier: "free",
    isDemo: true,
    passPercent: 60,
    color: "#f59e0b",
    stats: [
      {
        key: "talim_sifati",
        label: {
          uz: "Ta'lim sifati",
          ru: "Качество образования",
          en: "Education quality",
          kk: "Білім сапасы",
        },
        color: "#16a34a",
        initial: 50,
      },
      {
        key: "jamoa",
        label: { uz: "Jamoa ruhi", ru: "Командный дух", en: "Team spirit", kk: "Командалық рух" },
        color: "#0ea5e9",
        initial: 50,
      },
      {
        key: "moliya",
        label: { uz: "Moliya", ru: "Финансы", en: "Finance", kk: "Қаржы" },
        color: "#f59e0b",
        initial: 50,
      },
    ],
    ranks: [
      {
        min: 0,
        name: {
          uz: "Yangi tayinlangan",
          ru: "Новоназначенный",
          en: "Newly appointed",
          kk: "Жаңа тағайындалған",
        },
        emoji: "🌱",
        desc: {
          uz: "Endi boshlagan rahbar.",
          ru: "Только начал.",
          en: "Just starting out.",
          kk: "Енді бастаған.",
        },
      },
      {
        min: 150,
        name: {
          uz: "Ishonchli rahbar",
          ru: "Надёжный руководитель",
          en: "Reliable leader",
          kk: "Сенімді басшы",
        },
        emoji: "🧭",
        desc: {
          uz: "Barqaror natijalar.",
          ru: "Стабильные результаты.",
          en: "Steady results.",
          kk: "Тұрақты нәтижелер.",
        },
      },
      {
        min: 200,
        name: {
          uz: "Yetakchi menejer",
          ru: "Ведущий менеджер",
          en: "Leading manager",
          kk: "Жетекші менеджер",
        },
        emoji: "🏆",
        desc: {
          uz: "Muvozanatli va samarali boshqaruv.",
          ru: "Сбалансированное и эффективное управление.",
          en: "Balanced and effective management.",
          kk: "Теңгерімді және тиімді басқару.",
        },
      },
    ],
    translations: {
      uz: {
        name: "Direktor kuni",
        introText:
          "Siz maktab direktorisiz. Kun davomida qabul qiladigan qarorlaringiz ta'lim sifati, jamoa ruhi va moliyaga ta'sir qiladi.",
        description: "3 vaziyatli qaror simulyatori.",
      },
      ru: {
        name: "День директора",
        introText:
          "Вы — директор школы. Ваши решения в течение дня влияют на качество образования, командный дух и финансы.",
        description: "Симулятор решений из 3 ситуаций.",
      },
      en: {
        name: "Principal's Day",
        introText:
          "You are a school principal. Your decisions throughout the day affect education quality, team spirit and finances.",
        description: "A 3-situation decision simulator.",
      },
    },
    situations: [
      {
        text: {
          uz: "Ertalab tajribali o'qituvchi arizasini keltiradi: qo'shni maktab ko'proq maosh taklif qilyapti. U ketmoqchi.",
          ru: "Утром опытный учитель приносит заявление: соседняя школа предлагает больше зарплаты. Он хочет уйти.",
          en: "In the morning, an experienced teacher submits a resignation: a nearby school offers a higher salary. They want to leave.",
        },
        choices: [
          {
            text: {
              uz: "Ochiq suhbat qurib, rivojlanish va rag'bat imkonini taklif qilaman",
              ru: "Провожу открытую беседу и предлагаю развитие и стимулы",
              en: "Hold an open conversation and offer growth and incentives",
            },
            effects: { jamoa: 12, talim_sifati: 8, moliya: -5 },
          },
          {
            text: {
              uz: "Hech narsa qilmayman, ketsa ketsin",
              ru: "Ничего не делаю, пусть уходит",
              en: "Do nothing, let them leave",
            },
            effects: { jamoa: -10, talim_sifati: -12 },
          },
          {
            text: {
              uz: "Boshqalarga o'rnak bo'lsin deb ochiq tanbeh beraman",
              ru: "Публично отчитываю в назидание другим",
              en: "Publicly reprimand as a lesson to others",
            },
            effects: { jamoa: -15, talim_sifati: -5 },
          },
        ],
      },
      {
        text: {
          uz: "Byudjetda cheklangan mablag' bor. Ota-onalar qo'mitasi sport zalini yangilashni, o'qituvchilar esa o'quv qo'llanmalarни so'rayapti.",
          ru: "В бюджете ограниченные средства. Родительский комитет просит обновить спортзал, а учителя — учебные пособия.",
          en: "The budget is limited. The parents' committee wants to renovate the gym, while teachers request learning materials.",
        },
        choices: [
          {
            text: {
              uz: "Ehtiyojni tahlil qilib, ta'limga bevosita ta'sir qiladigan qo'llanmalarni ustun qo'yaman",
              ru: "Анализирую потребности и отдаю приоритет пособиям, напрямую влияющим на обучение",
              en: "Analyze needs and prioritize materials that directly affect learning",
            },
            effects: { talim_sifati: 15, moliya: -8, jamoa: 5 },
          },
          {
            text: {
              uz: "Hammasini sport zaliga sarflayman",
              ru: "Трачу всё на спортзал",
              en: "Spend everything on the gym",
            },
            effects: { talim_sifati: -8, jamoa: 5, moliya: -12 },
          },
          {
            text: {
              uz: "Qarorni cheksiz kechiktiraman",
              ru: "Откладываю решение на неопределённый срок",
              en: "Postpone the decision indefinitely",
            },
            effects: { jamoa: -8, talim_sifati: -5 },
          },
        ],
      },
      {
        text: {
          uz: "Yakuniy monitoring 8-sinflarda matematika natijalari past ekanini ko'rsatdi.",
          ru: "Итоговый мониторинг показал низкие результаты по математике в 8-х классах.",
          en: "The final monitoring shows low math results in 8th grade.",
        },
        choices: [
          {
            text: {
              uz: "Sabablarni tahlil qilib, metodik yordam va qo'shimcha mashg'ulot rejasini tuzaman",
              ru: "Анализирую причины и составляю план методической помощи и дополнительных занятий",
              en: "Analyze causes and build a plan of methodological support and extra sessions",
            },
            effects: { talim_sifati: 18, jamoa: 6, moliya: -5 },
          },
          {
            text: {
              uz: "O'qituvchini darhol ishdan bo'shataman",
              ru: "Немедленно увольняю учителя",
              en: "Immediately dismiss the teacher",
            },
            effects: { jamoa: -15, talim_sifati: -5 },
          },
          {
            text: {
              uz: "Natijalarni yashirib, hisobotni bezataman",
              ru: "Скрываю результаты и приукрашиваю отчёт",
              en: "Hide the results and embellish the report",
            },
            effects: { talim_sifati: -12, jamoa: -8 },
          },
        ],
      },
    ],
  });

  // S2 — Bog'cha mudirasi (kindergarten)
  await upsertSimulator({
    moduleId: simModKg.id,
    order: 1,
    tier: "free",
    passPercent: 60,
    color: "#16a34a",
    stats: [
      {
        key: "bolalar_xavfsizligi",
        label: {
          uz: "Bolalar xavfsizligi",
          ru: "Безопасность детей",
          en: "Child safety",
          kk: "Балалар қауіпсіздігі",
        },
        color: "#ef4444",
        initial: 50,
      },
      {
        key: "jamoa",
        label: { uz: "Jamoa", ru: "Команда", en: "Team", kk: "Команда" },
        color: "#0ea5e9",
        initial: 50,
      },
      {
        key: "ota_onalar",
        label: {
          uz: "Ota-onalar ishonchi",
          ru: "Доверие родителей",
          en: "Parents' trust",
          kk: "Ата-аналар сенімі",
        },
        color: "#8b5cf6",
        initial: 50,
      },
    ],
    ranks: [
      {
        min: 0,
        name: {
          uz: "Yosh mudira",
          ru: "Молодая заведующая",
          en: "Young director",
          kk: "Жас меңгеруші",
        },
        emoji: "🌷",
        desc: {
          uz: "Tajriba to'plamoqda.",
          ru: "Набирается опыта.",
          en: "Gaining experience.",
          kk: "Тәжірибе жинақтауда.",
        },
      },
      {
        min: 160,
        name: {
          uz: "G'amxo'r rahbar",
          ru: "Заботливый руководитель",
          en: "Caring leader",
          kk: "Қамқор басшы",
        },
        emoji: "🤝",
        desc: {
          uz: "Ishonchli va e'tiborli.",
          ru: "Надёжная и внимательная.",
          en: "Reliable and attentive.",
          kk: "Сенімді және мұқият.",
        },
      },
      {
        min: 210,
        name: {
          uz: "Namunali mudira",
          ru: "Образцовая заведующая",
          en: "Exemplary director",
          kk: "Үлгілі меңгеруші",
        },
        emoji: "⭐",
        desc: {
          uz: "Bolalar, jamoa va ota-onalar hurmatida.",
          ru: "Уважаема детьми, командой и родителями.",
          en: "Respected by children, team and parents.",
          kk: "Балалар, команда және ата-аналар құрметінде.",
        },
      },
    ],
    translations: {
      uz: {
        name: "Bog'cha mudirasi",
        introText:
          "Siz bog'cha mudirasisiz. Qarorlaringiz bolalar xavfsizligi, jamoa va ota-onalar ishonchiga ta'sir qiladi.",
        description: "4 vaziyatli qaror simulyatori.",
      },
      ru: {
        name: "Заведующая детсадом",
        introText:
          "Вы — заведующая детским садом. Ваши решения влияют на безопасность детей, команду и доверие родителей.",
        description: "Симулятор решений из 4 ситуаций.",
      },
      en: {
        name: "Kindergarten Head",
        introText:
          "You are a kindergarten head. Your decisions affect child safety, the team and parents' trust.",
        description: "A 4-situation decision simulator.",
      },
    },
    situations: [
      {
        text: {
          uz: "Tarbiyachi bir bola tez-tez charchagan va och kelayotganini aytadi. Oilada muammo bo'lishi mumkin.",
          ru: "Воспитатель сообщает, что ребёнок часто приходит усталым и голодным. Возможно, проблема в семье.",
          en: "A caregiver reports a child often comes tired and hungry. There may be a family issue.",
        },
        choices: [
          {
            text: {
              uz: "Ota-ona bilan ehtiyotkorlik bilan suhbatlashib, yordam yo'lini izlayman",
              ru: "Тактично беседую с родителем и ищу пути помощи",
              en: "Tactfully talk with the parent and look for ways to help",
            },
            effects: { bolalar_xavfsizligi: 12, ota_onalar: 10, jamoa: 5 },
          },
          {
            text: {
              uz: "E'tibor bermayman, bu bizning ishimiz emas",
              ru: "Игнорирую, это не наше дело",
              en: "Ignore it, not our business",
            },
            effects: { bolalar_xavfsizligi: -18, ota_onalar: -8 },
          },
          {
            text: {
              uz: "Ota-onani boshqalar oldida ayblayman",
              ru: "Обвиняю родителя при других",
              en: "Blame the parent in front of others",
            },
            effects: { ota_onalar: -15, jamoa: -5 },
          },
        ],
      },
      {
        text: {
          uz: "Guruh xonasidagi bir necha o'yinchoq sinib, mayda detallar bilan xavf tug'dirmoqda.",
          ru: "Несколько игрушек в группе сломаны и представляют опасность мелкими деталями.",
          en: "Several toys in the group are broken and pose a hazard with small parts.",
        },
        choices: [
          {
            text: {
              uz: "Darhol olib qo'yaman va xavfsizlik tekshiruvini o'tkazaman",
              ru: "Немедленно убираю и провожу проверку безопасности",
              en: "Remove them immediately and run a safety check",
            },
            effects: { bolalar_xavfsizligi: 15, jamoa: 4 },
          },
          {
            text: {
              uz: "Keyinroq, imkon bo'lganda hal qilaman",
              ru: "Решу позже, когда будет возможность",
              en: "Deal with it later when possible",
            },
            effects: { bolalar_xavfsizligi: -12 },
          },
          {
            text: {
              uz: "Tarbiyachini ayblab qo'yaman",
              ru: "Просто обвиняю воспитателя",
              en: "Just blame the caregiver",
            },
            effects: { jamoa: -10, bolalar_xavfsizligi: -5 },
          },
        ],
      },
      {
        text: {
          uz: "Yosh tarbiyachi bolalar bilan muloqotda qiynalyapti, bir necha shikoyat keldi.",
          ru: "Молодой воспитатель испытывает трудности в общении с детьми, поступило несколько жалоб.",
          en: "A young caregiver struggles to communicate with children; several complaints came in.",
        },
        choices: [
          {
            text: {
              uz: "Nastavnik biriktirib, amaliy yordam va o'qitish tashkil qilaman",
              ru: "Прикрепляю наставника и организую практическую помощь и обучение",
              en: "Assign a mentor and organize practical support and training",
            },
            effects: { jamoa: 14, bolalar_xavfsizligi: 6, ota_onalar: 4 },
          },
          {
            text: {
              uz: "Sinov muddatida ishdan bo'shataman",
              ru: "Увольняю на испытательном сроке",
              en: "Dismiss during the probation period",
            },
            effects: { jamoa: -12 },
          },
          {
            text: {
              uz: "Muammoni e'tiborsiz qoldiraman",
              ru: "Оставляю проблему без внимания",
              en: "Leave the problem unaddressed",
            },
            effects: { bolalar_xavfsizligi: -8, ota_onalar: -6 },
          },
        ],
      },
      {
        text: {
          uz: "Ota-onalar yig'ilishida bir guruh ota-ona ovqatlanish sifatidan norozi.",
          ru: "На родительском собрании группа родителей недовольна качеством питания.",
          en: "At the parents' meeting, a group of parents is dissatisfied with the meal quality.",
        },
        choices: [
          {
            text: {
              uz: "Menyuni ochiq ko'rsatib, mutaxassis bilan tekshiruv va tuzatish taklif qilaman",
              ru: "Открыто показываю меню, предлагаю проверку со специалистом и корректировку",
              en: "Openly show the menu and propose a specialist review and correction",
            },
            effects: { ota_onalar: 14, bolalar_xavfsizligi: 8, moliya: -4 },
          },
          {
            text: {
              uz: "Norozilikni rad etib, hammasi joyida deyman",
              ru: "Отрицаю претензии, говорю, что всё в порядке",
              en: "Deny the complaints, say everything is fine",
            },
            effects: { ota_onalar: -14, jamoa: -4 },
          },
          {
            text: {
              uz: "Yig'ilishni to'xtataman",
              ru: "Прекращаю собрание",
              en: "End the meeting",
            },
            effects: { ota_onalar: -10 },
          },
        ],
      },
    ],
  });

  // ===== [psycho] ARXETIP PROFIL O'YINI (mode=psycho — ballsiz, statdan istisno) =====
  // Vaziyat→tanlov→trait effekti (server-only)→dominant trait→arxetip. "To'g'ri javob yo'q".
  const P = (uz, ru, en) => ({ uz, ru, en }); // qisqa yordamchi (situation/choice matni uz/ru/en)
  await upsertSimulator({
    order: 1,
    tier: "free",
    isDemo: false,
    passPercent: 0,
    color: "#8b5cf6",
    mode: "psycho",
    stats: [
      {
        key: "strateg",
        label: {
          uz: "Strategik fikrlash",
          ru: "Стратегическое мышление",
          en: "Strategic thinking",
          kk: "Стратегиялық ойлау",
        },
        color: "#6366f1",
        initial: 0,
      },
      {
        key: "murabbiy",
        label: {
          uz: "Odamlarni rivojlantirish",
          ru: "Развитие людей",
          en: "Developing people",
          kk: "Адамдарды дамыту",
        },
        color: "#16a34a",
        initial: 0,
      },
      {
        key: "tizim",
        label: {
          uz: "Tizim va tartib",
          ru: "Система и порядок",
          en: "Systems & order",
          kk: "Жүйе мен тәртіп",
        },
        color: "#0ea5e9",
        initial: 0,
      },
      {
        key: "ilhom",
        label: {
          uz: "Ilhom va vizyon",
          ru: "Вдохновение и видение",
          en: "Inspiration & vision",
          kk: "Шабыт пен көзқарас",
        },
        color: "#f59e0b",
        initial: 0,
      },
      {
        key: "muvozanat",
        label: {
          uz: "Muvozanat va g'amxo'rlik",
          ru: "Баланс и забота",
          en: "Balance & care",
          kk: "Теңгерім мен қамқорлық",
        },
        color: "#ec4899",
        initial: 0,
      },
    ],
    ranks: [],
    archetypes: [
      {
        key: "strateg",
        emoji: "🎯",
        name: { uz: "Strateg", ru: "Стратег", en: "The Strategist", kk: "Стратег" },
        desc: {
          uz: "Uzoqni ko'rasiz, qarorlarni ma'lumot va maqsadga tayanib qabul qilasiz.",
          ru: "Вы видите далеко и принимаете решения на основе данных и целей.",
          en: "You see far ahead and decide based on data and goals.",
          kk: "Сіз алысты көресіз және шешімді деректер мен мақсатқа сүйеніп қабылдайсыз.",
        },
        strengths: {
          uz: "Rejalashtirish, ustuvorlik belgilash, tahlil.",
          ru: "Планирование, приоритизация, анализ.",
          en: "Planning, prioritization, analysis.",
          kk: "Жоспарлау, басымдық, талдау.",
        },
        growth: {
          uz: "Odamlarning his-tuyg'ulariga ko'proq e'tibor bering.",
          ru: "Уделяйте больше внимания чувствам людей.",
          en: "Pay more attention to people's emotions.",
          kk: "Адамдардың сезіміне көбірек көңіл бөліңіз.",
        },
      },
      {
        key: "murabbiy",
        emoji: "🌱",
        name: {
          uz: "Murabbiy-lider",
          ru: "Лидер-наставник",
          en: "The Mentor",
          kk: "Тәлімгер-көшбасшы",
        },
        desc: {
          uz: "Odamlarni o'stirasiz, har kimning salohiyatini ochishga intilasiz.",
          ru: "Вы развиваете людей и раскрываете их потенциал.",
          en: "You grow people and unlock their potential.",
          kk: "Сіз адамдарды дамытып, әлеуетін ашасыз.",
        },
        strengths: {
          uz: "Empatiya, jamoa qurish, ustozlik.",
          ru: "Эмпатия, командообразование, наставничество.",
          en: "Empathy, team-building, mentoring.",
          kk: "Эмпатия, команда құру, тәлімгерлік.",
        },
        growth: {
          uz: "Qat'iy qarorlar va natija bosimini ham unutmang.",
          ru: "Не забывайте о твёрдых решениях и фокусе на результат.",
          en: "Don't forget firm decisions and results focus.",
          kk: "Батыл шешім мен нәтижені де ұмытпаңыз.",
        },
      },
      {
        key: "tizim",
        emoji: "🏗️",
        name: {
          uz: "Tizim-quruvchi",
          ru: "Системостроитель",
          en: "The Systems Builder",
          kk: "Жүйе құрушы",
        },
        desc: {
          uz: "Aniq jarayon va tartib qurasiz, barqarorlik yaratasiz.",
          ru: "Вы строите чёткие процессы и создаёте стабильность.",
          en: "You build clear processes and create stability.",
          kk: "Сіз нақты процестер құрып, тұрақтылық жасайсыз.",
        },
        strengths: {
          uz: "Tashkilotchilik, izchillik, sifat nazorati.",
          ru: "Организованность, последовательность, контроль качества.",
          en: "Organization, consistency, quality control.",
          kk: "Ұйымшылдық, дәйектілік, сапа бақылауы.",
        },
        growth: {
          uz: "Moslashuvchanlik va yangi g'oyalarga ochiqlikni oshiring.",
          ru: "Развивайте гибкость и открытость новому.",
          en: "Grow flexibility and openness to new ideas.",
          kk: "Икемділік пен жаңалыққа ашықтықты арттырыңыз.",
        },
      },
      {
        key: "ilhom",
        emoji: "✨",
        name: {
          uz: "Ilhomlantiruvchi",
          ru: "Вдохновитель",
          en: "The Inspirer",
          kk: "Шабыттандырушы",
        },
        desc: {
          uz: "Vizyon bilan yetaklaysiz, odamlarni umumiy orzu atrofida birlashtirasiz.",
          ru: "Вы ведёте видением и объединяете людей вокруг общей мечты.",
          en: "You lead with vision and unite people around a shared dream.",
          kk: "Сіз көзқараспен жетелеп, адамдарды ортақ арман төңірегінде біріктіресіз.",
        },
        strengths: {
          uz: "Motivatsiya, kommunikatsiya, o'zgarishlarni boshlash.",
          ru: "Мотивация, коммуникация, инициация изменений.",
          en: "Motivation, communication, driving change.",
          kk: "Мотивация, коммуникация, өзгеріс бастау.",
        },
        growth: {
          uz: "G'oyalarni izchil rejaga aylantirishga e'tibor bering.",
          ru: "Уделяйте внимание превращению идей в план.",
          en: "Focus on turning ideas into steady plans.",
          kk: "Идеяны жоспарға айналдыруға көңіл бөліңіз.",
        },
      },
      {
        key: "muvozanat",
        emoji: "⚖️",
        name: {
          uz: "Muvozanat-saqlovchi",
          ru: "Хранитель баланса",
          en: "The Balancer",
          kk: "Теңгерім сақтаушы",
        },
        desc: {
          uz: "Inson va natija muvozanatini saqlaysiz, munosabatlarни asraysiz.",
          ru: "Вы храните баланс людей и результата, бережёте отношения.",
          en: "You keep the balance of people and results, protecting relationships.",
          kk: "Сіз адам мен нәтиже теңгерімін сақтап, қарым-қатынасты қорғайсыз.",
        },
        strengths: {
          uz: "Murosa, barqarorlik, g'amxo'rlik.",
          ru: "Компромисс, стабильность, забота.",
          en: "Compromise, stability, care.",
          kk: "Ымыра, тұрақтылық, қамқорлық.",
        },
        growth: {
          uz: "Ba'zan qat'iy tanlov va tavakkalchilik ham zarur.",
          ru: "Иногда нужны твёрдый выбор и разумный риск.",
          en: "Sometimes firm choices and calculated risk are needed.",
          kk: "Кейде батыл таңдау мен есептелген тәуекел қажет.",
        },
      },
    ],
    translations: {
      uz: {
        name: "Qanday ta'lim menejerisiz?",
        introText:
          "8 ta hayotiy vaziyat. Har birida sizga eng yaqin yondashuvni tanlang — natijada boshqaruv arxetipingizni bilib olasiz. To'g'ri javob yo'q, bu ball emas — o'zingizni yaxshiroq tushunish uchun.",
        description: "Arxetip profil o'yini — ballsiz, mulohaza uchun.",
      },
      ru: {
        name: "Какой вы менеджер образования?",
        introText:
          "8 жизненных ситуаций. В каждой выберите близкий вам подход — и узнаете свой управленческий архетип. Правильных ответов нет, это не баллы — чтобы лучше понять себя.",
        description: "Игра-профиль архетипа — без баллов, для размышления.",
      },
      en: {
        name: "What kind of education manager are you?",
        introText:
          "8 real situations. In each, pick the approach closest to you — and discover your management archetype. There are no right answers, no scores — just to understand yourself better.",
        description: "Archetype profile game — no scores, for reflection.",
      },
    },
    situations: [
      {
        text: P(
          "Yangi o'quv yili boshlanmoqda. Jamoaga qanday yondashasiz?",
          "Начинается новый учебный год. Как вы подойдёте к команде?",
          "A new school year begins. How do you approach your team?",
        ),
        choices: [
          {
            text: P(
              "Yillik maqsad va ko'rsatkichlarni aniqlab, reja tuzaman",
              "Определяю годовые цели и показатели, составляю план",
              "Set annual goals and metrics, build a plan",
            ),
            effects: { strateg: 10 },
          },
          {
            text: P(
              "Har bir xodim bilan suhbatlashib, rivoj rejasini tuzaman",
              "Беседую с каждым сотрудником и составляю план развития",
              "Talk with each staff member and build a growth plan",
            ),
            effects: { murabbiy: 10 },
          },
          {
            text: P(
              "Aniq qoida va jarayonlar bilan tartib o'rnataman",
              "Устанавливаю порядок через чёткие правила и процессы",
              "Set order through clear rules and processes",
            ),
            effects: { tizim: 10 },
          },
          {
            text: P(
              "Umumiy vizyon va ilhomlantiruvchi maqsad bilan boshlayman",
              "Начинаю с общего видения и вдохновляющей цели",
              "Start with a shared vision and an inspiring goal",
            ),
            effects: { ilhom: 10 },
          },
        ],
      },
      {
        text: P(
          "Kutilmaganda byudjet qisqardi. Birinchi harakatingiz?",
          "Внезапно сократился бюджет. Ваше первое действие?",
          "The budget was suddenly cut. Your first move?",
        ),
        choices: [
          {
            text: P(
              "Vaziyatni tahlil qilib, ustuvorliklarni qayta belgilayman",
              "Анализирую ситуацию и пересматриваю приоритеты",
              "Analyze and re-prioritize",
            ),
            effects: { strateg: 10 },
          },
          {
            text: P(
              "Zaxira reja va protsedurani ishga solaman",
              "Запускаю резервный план и процедуру",
              "Activate the backup plan and procedure",
            ),
            effects: { tizim: 10 },
          },
          {
            text: P(
              "Jamoani tinchlantirib, hech kim zarar ko'rmasligini ta'minlayman",
              "Успокаиваю команду и слежу, чтобы никто не пострадал",
              "Calm the team and ensure no one is harmed",
            ),
            effects: { muvozanat: 10 },
          },
          {
            text: P(
              "Qiyinchilikni imkoniyatga aylantiruvchi g'oya taklif qilaman",
              "Предлагаю идею, превращающую трудность в возможность",
              "Offer an idea that turns the difficulty into opportunity",
            ),
            effects: { ilhom: 10 },
          },
        ],
      },
      {
        text: P(
          "Jamoada ikki xodim o'rtasida nizo chiqdi. Qanday hal qilasiz?",
          "Между двумя сотрудниками возник конфликт. Как решаете?",
          "A conflict arose between two staff members. How do you resolve it?",
        ),
        choices: [
          {
            text: P(
              "Ikkala tomonni tinglaб, o'sish nuqtasi sifatida ishlayman",
              "Выслушиваю обе стороны и работаю как с точкой роста",
              "Hear both sides and treat it as a growth point",
            ),
            effects: { murabbiy: 10 },
          },
          {
            text: P(
              "Murosaga keltirib, munosabatlarni tiklayman",
              "Привожу к компромиссу и восстанавливаю отношения",
              "Reach a compromise and restore the relationship",
            ),
            effects: { muvozanat: 10 },
          },
          {
            text: P(
              "Aniq qoida va reglamentga tayanib qaror qabul qilaman",
              "Принимаю решение по чётким правилам и регламенту",
              "Decide based on clear rules and regulations",
            ),
            effects: { tizim: 10 },
          },
          {
            text: P(
              "Nizoning tub sababini topib, tizimli yechim qidiraman",
              "Нахожу коренную причину и ищу системное решение",
              "Find the root cause and seek a systemic fix",
            ),
            effects: { strateg: 10 },
          },
        ],
      },
      {
        text: P(
          "Yangi tashabbus joriy qilmoqchisiz. Qanday boshlaysiz?",
          "Хотите внедрить новую инициативу. С чего начнёте?",
          "You want to launch a new initiative. How do you start?",
        ),
        choices: [
          {
            text: P(
              "Jamoani vizyon bilan ilhomlantirib, ergashtiraman",
              "Вдохновляю команду видением и веду за собой",
              "Inspire the team with a vision and lead them",
            ),
            effects: { ilhom: 10 },
          },
          {
            text: P(
              "Pilot loyiha va o'lchash mezonlari bilan sinab ko'raman",
              "Тестирую через пилот и критерии измерения",
              "Test via a pilot with measurable criteria",
            ),
            effects: { strateg: 10 },
          },
          {
            text: P(
              "Bosqichma-bosqich reja va mas'uliyat taqsimoti tuzaman",
              "Составляю поэтапный план и распределяю ответственность",
              "Build a step-by-step plan and assign responsibility",
            ),
            effects: { tizim: 10 },
          },
          {
            text: P(
              "Xodimlarni o'rgatib, jarayonga tayyorlayman",
              "Обучаю сотрудников и готовлю их к процессу",
              "Train staff and prepare them for the process",
            ),
            effects: { murabbiy: 10 },
          },
        ],
      },
      {
        text: P(
          "Jamoa katta natijaga erishdi. Buni qanday nishonlaysiz?",
          "Команда достигла большого результата. Как отметите?",
          "The team achieved a big result. How do you celebrate?",
        ),
        choices: [
          {
            text: P(
              "Har kimning hissasini alohida tan olaman",
              "Отдельно признаю вклад каждого",
              "Recognize each person's contribution individually",
            ),
            effects: { murabbiy: 10 },
          },
          {
            text: P(
              "Umumiy g'alaba sifatida ruhlantirib nishonlayman",
              "Отмечаю как общую победу, вдохновляя всех",
              "Celebrate as a shared win, inspiring everyone",
            ),
            effects: { ilhom: 10 },
          },
          {
            text: P(
              "Kamtarona, jamoaga rahmat aytib o'taman",
              "Скромно благодарю команду",
              "Modestly thank the team",
            ),
            effects: { muvozanat: 10 },
          },
          {
            text: P(
              "Natijani tahlil qilib, keyingi maqsadni belgilayman",
              "Анализирую результат и ставлю следующую цель",
              "Analyze the result and set the next goal",
            ),
            effects: { strateg: 10 },
          },
        ],
      },
      {
        text: P(
          "Yuqori bosim va qisqa muddat. Qanday ishlaysiz?",
          "Высокое давление и сжатый срок. Как работаете?",
          "High pressure and a tight deadline. How do you work?",
        ),
        choices: [
          {
            text: P(
              "Vazifalarni tartibga solib, jarayonni nazorat qilaman",
              "Упорядочиваю задачи и контролирую процесс",
              "Order the tasks and control the process",
            ),
            effects: { tizim: 10 },
          },
          {
            text: P(
              "Eng muhim natijaga fokuslanaman, qolganini keyinga qoldiraman",
              "Фокусируюсь на главном, остальное — потом",
              "Focus on the key result, defer the rest",
            ),
            effects: { strateg: 10 },
          },
          {
            text: P(
              "Jamoaning kuchini asrab, barqaror sur'atni saqlayman",
              "Берегу силы команды и держу устойчивый темп",
              "Protect the team's energy and keep a steady pace",
            ),
            effects: { muvozanat: 10 },
          },
          {
            text: P(
              "Jamoani motivatsiya bilan safarbar qilaman",
              "Мобилизую команду мотивацией",
              "Rally the team with motivation",
            ),
            effects: { ilhom: 10 },
          },
        ],
      },
      {
        text: P(
          "Xodim jiddiy xato qildi. Reaksiyangiz?",
          "Сотрудник допустил серьёзную ошибку. Ваша реакция?",
          "A staff member made a serious mistake. Your reaction?",
        ),
        choices: [
          {
            text: P(
              "Xatoni o'rganish imkoniyatiga aylantirib, yordam beraman",
              "Превращаю ошибку в урок и помогаю",
              "Turn the mistake into a lesson and help",
            ),
            effects: { murabbiy: 10 },
          },
          {
            text: P(
              "Jarayonni tuzatib, takrorlanmasligini ta'minlayman",
              "Исправляю процесс, чтобы это не повторилось",
              "Fix the process so it won't repeat",
            ),
            effects: { tizim: 10 },
          },
          {
            text: P(
              "Insonni qo'llab, ishonchni saqlayman",
              "Поддерживаю человека и сохраняю доверие",
              "Support the person and keep their trust",
            ),
            effects: { muvozanat: 10 },
          },
          {
            text: P(
              "Xato tizimli sababini topib bartaraf etaman",
              "Нахожу и устраняю системную причину",
              "Find and remove the systemic cause",
            ),
            effects: { strateg: 10 },
          },
        ],
      },
      {
        text: P(
          "Kelajak haqida o'ylaysiz. Diqqatingiz asosan qayerda?",
          "Вы думаете о будущем. На чём главный фокус?",
          "You think about the future. Where is your main focus?",
        ),
        choices: [
          {
            text: P(
              "Uzoq muddatli strategiya va o'sish yo'nalishi",
              "Долгосрочная стратегия и направление роста",
              "Long-term strategy and growth direction",
            ),
            effects: { strateg: 10 },
          },
          {
            text: P(
              "Jamoani birlashtiruvchi katta orzu",
              "Большая мечта, объединяющая команду",
              "A big dream that unites the team",
            ),
            effects: { ilhom: 10 },
          },
          {
            text: P(
              "Kelajak yetakchilarini tayyorlash",
              "Подготовка будущих лидеров",
              "Preparing future leaders",
            ),
            effects: { murabbiy: 10 },
          },
          {
            text: P(
              "Barqaror, takrorlanadigan tizim qurish",
              "Построение устойчивой воспроизводимой системы",
              "Building a stable, repeatable system",
            ),
            effects: { tizim: 10 },
          },
        ],
      },
    ],
  });

  // ===== KURSLAR / DARSLAR =====
  await upsertCourse({
    moduleId: modSchoolMgmt.id,
    category: "school",
    order: 1,
    tier: "free",
    isDemo: true,
    translations: {
      uz: {
        title: "Ta'lim rahbari uchun boshqaruv asoslari",
        description: "Menejment funksiyalari va amaliy vositalar.",
      },
      ru: {
        title: "Основы управления для руководителя образования",
        description: "Функции менеджмента и практические инструменты.",
      },
      en: {
        title: "Management Basics for Education Leaders",
        description: "Management functions and practical tools.",
      },
    },
    lessons: [
      {
        text: {
          uz: {
            title: "Menejmentning to'rt funksiyasi",
            body: "Boshqaruv to'rt asosiy funksiyaga tayanadi: rejalashtirish, tashkil etish, rag'batlantirish (motivatsiya) va nazorat. Rejalashtirish maqsad va resurslarni belgilaydi. Tashkil etish tuzilma va rollarni yaratadi. Motivatsiya jamoani maqsad sari harakatlantiradi. Nazorat esa natijani o'lchab, og'ishlarni tuzatadi. Ta'lim tashkilotida bu funksiyalar o'quv jarayoni sifatiga bevosita xizmat qilishi kerak — ya'ni har bir qaror pirovardida o'quvchi natijasiga qanday ta'sir qilishini so'rash muhim.",
          },
          ru: {
            title: "Четыре функции менеджмента",
            body: "Управление опирается на четыре функции: планирование, организация, мотивация и контроль. Планирование определяет цели и ресурсы. Организация создаёт структуру и роли. Мотивация направляет команду к цели. Контроль измеряет результат и корректирует отклонения. В образовательной организации эти функции должны напрямую служить качеству учебного процесса.",
          },
          en: {
            title: "The Four Functions of Management",
            body: "Management rests on four functions: planning, organizing, motivating and controlling. Planning defines goals and resources. Organizing creates structure and roles. Motivation moves the team toward the goal. Control measures results and corrects deviations. In an education organization these functions must directly serve the quality of the learning process.",
          },
        },
      },
      {
        text: {
          uz: {
            title: "Maqsad qo'yish: SMART va OKR",
            body: "Samarali maqsad aniq va o'lchanadigan bo'lishi kerak. SMART mezoni: Specific (aniq), Measurable (o'lchanadigan), Achievable (erishsa bo'ladigan), Relevant (dolzarb), Time-bound (muddatli). OKR (Objectives & Key Results) esa ilhomlantiruvchi maqsad va uni o'lchaydigan asosiy natijalarni bog'laydi. Masalan: \"Boshlang'ich sinflarda o'qish savodxonligini oshirish\" maqsadi uchun asosiy natija — \"chorak oxiriga o'qish tezligi normativga yetgan o'quvchilar ulushini 60%dan 80%ga yetkazish\".",
          },
          ru: {
            title: "Постановка целей: SMART и OKR",
            body: "Эффективная цель должна быть конкретной и измеримой. Критерий SMART: Specific, Measurable, Achievable, Relevant, Time-bound. OKR связывает вдохновляющую цель с измеримыми ключевыми результатами. Например, для цели «повысить грамотность чтения в начальных классах» ключевой результат — «довести долю учеников, достигших норматива скорости чтения, с 60% до 80% к концу четверти».",
          },
          en: {
            title: "Goal Setting: SMART and OKR",
            body: "An effective goal must be specific and measurable. SMART criteria: Specific, Measurable, Achievable, Relevant, Time-bound. OKR links an inspiring objective to measurable key results. For example, for the goal 'improve reading literacy in primary grades', a key result would be 'raise the share of students meeting the reading-speed benchmark from 60% to 80% by the end of the quarter'.",
          },
        },
      },
      {
        text: {
          uz: {
            title: "Vakolat berish (delegatsiya) san'ati",
            body: "Delegatsiya — vazifani boshqa xodimga mas'uliyat va vakolat bilan topshirish. To'g'ri delegatsiya jamoa salohiyatini o'stiradi va rahbarni strategik ishlarga bo'shatadi. Bosqichlar: (1) mos vazifa va odamни tanlash, (2) kutilgan natija va muddatni aniq bayon qilish, (3) kerakli resurs va vakolatni berish, (4) nazorat nuqtalarini kelishish, (5) natijani birgalikda ko'rib chiqish. Delegatsiya — mas'uliyatdan qochish emas; yakuniy javobgarlik baribir rahbarda qoladi.",
          },
          ru: {
            title: "Искусство делегирования",
            body: "Делегирование — передача задачи сотруднику вместе с ответственностью и полномочиями. Правильное делегирование развивает потенциал команды и освобождает руководителя для стратегических задач. Этапы: (1) выбрать подходящую задачу и человека, (2) чётко изложить ожидаемый результат и срок, (3) предоставить ресурсы и полномочия, (4) согласовать точки контроля, (5) совместно разобрать результат. Делегирование — не уход от ответственности; конечная ответственность остаётся на руководителе.",
          },
          en: {
            title: "The Art of Delegation",
            body: "Delegation means handing a task to an employee together with responsibility and authority. Proper delegation grows team capacity and frees the leader for strategic work. Steps: (1) choose a suitable task and person, (2) clearly state the expected result and deadline, (3) provide resources and authority, (4) agree on checkpoints, (5) review the result together. Delegation is not avoiding responsibility; the ultimate accountability still rests with the leader.",
          },
        },
      },
    ],
  });

  await upsertCourse({
    moduleId: modKgPedagogy.id,
    category: "kindergarten",
    order: 1,
    tier: "free",
    translations: {
      uz: {
        title: "Bog'cha rahbari uchun pedagogik yetakchilik",
        description: "Erta rivojlanishni sifatli tashkil etish.",
      },
      ru: {
        title: "Педагогическое лидерство для руководителя детсада",
        description: "Качественная организация раннего развития.",
      },
      en: {
        title: "Pedagogical Leadership for Kindergarten Heads",
        description: "Quality organization of early development.",
      },
    },
    lessons: [
      {
        text: {
          uz: {
            title: "O'yin orqali o'rganish",
            body: "Maktabgacha yoshda o'yin — yetakchi faoliyat. Bola o'yin orqali tilni, ijtimoiy qoidalarni, muammo yechishni va hissiy boshqaruvni o'rganadi. Rahbar vazifasi — tarbiyachilar o'yinni \"vaqt o'tkazish\" emas, balki maqsadli rivojlantiruvchi vosita sifatida ko'rishini ta'minlash. Buning uchun rivojlantiruvchi muhit, tarbiyachi kuzatuvi va bolaning tashabbusiga hurmat kerak.",
          },
          ru: {
            title: "Обучение через игру",
            body: "В дошкольном возрасте игра — ведущая деятельность. Через игру ребёнок осваивает язык, социальные правила, решение проблем и эмоциональную регуляцию. Задача руководителя — обеспечить, чтобы воспитатели видели игру не как «времяпрепровождение», а как целенаправленное развивающее средство. Для этого нужны развивающая среда, наблюдение воспитателя и уважение к инициативе ребёнка.",
          },
          en: {
            title: "Learning Through Play",
            body: "In preschool age, play is the leading activity. Through play a child masters language, social rules, problem solving and emotional regulation. The leader's task is to ensure caregivers see play not as 'passing time' but as a purposeful developmental tool. This requires a developing environment, caregiver observation and respect for the child's initiative.",
          },
        },
      },
      {
        text: {
          uz: {
            title: "Rivojlantiruvchi muhitni loyihalash",
            body: "Predmetli-fazoviy muhit xavfsiz, boy, moslashuvchan va bolaga ochiq bo'lishi kerak. Materiallar bola yoshiga mos, turli faoliyat markazlariga (kitob, konstruktor, rolli o'yin, tabiat) bo'lingan bo'lsin. Muhit bolaga tanlov erkinligini beradi va mustaqillikni rag'batlantiradi. Rahbar muntazam ravishda muhitni kuzatib, uni bola qiziqishlariga qarab yangilab turishi lozim.",
          },
          ru: {
            title: "Проектирование развивающей среды",
            body: "Предметно-пространственная среда должна быть безопасной, насыщенной, вариативной и доступной ребёнку. Материалы соответствуют возрасту и разделены на центры активности (книги, конструкторы, ролевая игра, природа). Среда даёт ребёнку свободу выбора и поощряет самостоятельность. Руководитель регулярно наблюдает за средой и обновляет её в соответствии с интересами детей.",
          },
          en: {
            title: "Designing a Developing Environment",
            body: "The subject-spatial environment must be safe, rich, flexible and accessible to the child. Materials are age-appropriate and divided into activity centers (books, construction, role play, nature). The environment gives the child freedom of choice and encourages independence. The leader regularly observes the environment and refreshes it according to children's interests.",
          },
        },
      },
      {
        text: {
          uz: {
            title: "Ota-onalar bilan sheriklik",
            body: "Sifatli erta rivojlanish oila bilan sheriklikda quriladi. Bir tomonlama e'lonlar emas, ikki tomonlama muloqot kerak: bolaning yutuqlari haqida muntazam teskari aloqa, ota-onaning kuzatuvlarini eshitish, birgalikdagi tadbirlar. Rahbar tarbiyachilarga ota-onalar bilan ishonch ko'prigini qurishga yordam beradi — bu bola rivojlanishida uzluksizlikni ta'minlaydi.",
          },
          ru: {
            title: "Партнёрство с родителями",
            body: "Качественное раннее развитие строится в партнёрстве с семьёй. Нужны не односторонние объявления, а двусторонний диалог: регулярная обратная связь об успехах ребёнка, внимание к наблюдениям родителей, совместные мероприятия. Руководитель помогает воспитателям выстраивать мост доверия с родителями — это обеспечивает непрерывность в развитии ребёнка.",
          },
          en: {
            title: "Partnership with Parents",
            body: "Quality early development is built in partnership with the family. It needs two-way dialogue rather than one-way announcements: regular feedback on the child's progress, attention to parents' observations, joint activities. The leader helps caregivers build a bridge of trust with parents — this ensures continuity in the child's development.",
          },
        },
      },
    ],
  });

  // ===== MATERIALLAR =====
  // Kichik matnli fayl (storage majburiy emas — DB metadata; storageKey placeholder).
  await upsertMaterialModule({
    category: "school",
    order: 1,
    tier: "free",
    translations: {
      uz: {
        name: "Rahbar hujjatlar to'plami",
        description: "Maktab rahbari uchun namunaviy shablonlar.",
      },
      ru: {
        name: "Набор документов руководителя",
        description: "Типовые шаблоны для руководителя школы.",
      },
      en: { name: "Leader's Document Kit", description: "Sample templates for a school leader." },
    },
    topics: [
      {
        name: {
          uz: { name: "Rejalashtirish shablonlari" },
          ru: { name: "Шаблоны планирования" },
          en: { name: "Planning Templates" },
        },
        files: [
          {
            body: [
              "Maktab rahbari uchun yillik ish rejasi namunasi.",
              "",
              "1. Tashkiliy-pedagogik ishlar (sentyabr-may).",
              "2. Ichki nazorat jadvali va monitoring nuqtalari.",
              "3. Malaka oshirish va attestatsiya rejasi.",
              "4. Ota-onalar bilan ishlash va hamkorlik.",
              "",
              "Ushbu shablon namuna sifatida berilgan; muassasa",
              "sharoitiga moslab to'ldiriladi.",
            ],
            name: {
              uz: { name: "Yillik ish rejasi — namuna" },
              ru: { name: "Годовой план работы — образец" },
              en: { name: "Annual Work Plan — sample" },
            },
          },
          {
            type: "image",
            name: {
              uz: { name: "Reja tuzilmasi — infografika" },
              ru: { name: "Структура плана — инфографика" },
              en: { name: "Plan structure — infographic" },
            },
          },
        ],
      },
      {
        name: {
          uz: { name: "Monitoring va hisobot" },
          ru: { name: "Мониторинг и отчётность" },
          en: { name: "Monitoring & Reporting" },
        },
        files: [
          {
            body: [
              "Ichki nazorat cheklisti (namuna).",
              "",
              "- Dars jadvali va yuklamaning me'yorga muvofiqligi.",
              "- Hujjatlar yuritilishi (jurnal, tarbiyaviy reja).",
              "- O'quv jarayoni sifati va o'zlashtirish tahlili.",
              "- Xavfsizlik va sanitariya talablari.",
              "",
              "Har bo'lim bo'yicha holat: bajarildi / qisman / bajarilmadi.",
            ],
            name: {
              uz: { name: "Ichki nazorat cheklisti" },
              ru: { name: "Чек-лист внутреннего контроля" },
              en: { name: "Internal Control Checklist" },
            },
          },
        ],
      },
    ],
  });

  await upsertMaterialModule({
    category: "kindergarten",
    order: 1,
    tier: "standart",
    isPremium: true,
    translations: {
      uz: {
        name: "Bog'cha metodik resurslari",
        description: "Erta rivojlanish uchun metodik materiallar.",
      },
      ru: {
        name: "Методические ресурсы детсада",
        description: "Методические материалы для раннего развития.",
      },
      en: {
        name: "Kindergarten Methodical Resources",
        description: "Methodical materials for early development.",
      },
    },
    topics: [
      {
        name: {
          uz: { name: "Pedagogik diagnostika" },
          ru: { name: "Педагогическая диагностика" },
          en: { name: "Pedagogical Diagnostics" },
        },
        files: [
          {
            body: [
              "Bola rivojlanishini kuzatish kartasi (namuna).",
              "",
              "Yo'nalishlar:",
              "- Jismoniy rivojlanish va harakat ko'nikmalari.",
              "- Nutq va muloqot.",
              "- Ijtimoiy-hissiy rivojlanish.",
              "- Bilish faoliyati va tafakkur.",
              "",
              "Baholash: shakllangan / shakllanmoqda / boshlang'ich.",
            ],
            name: {
              uz: { name: "Rivojlanish kuzatuv kartasi" },
              ru: { name: "Карта наблюдения развития" },
              en: { name: "Development Observation Card" },
            },
          },
        ],
      },
    ],
  });

  // ===== LIVE TEST (T1 savollariga havola) =====
  const t1Questions = await prisma.question.findMany({
    where: { testId: t1.id, isDeleted: false },
    orderBy: { order: "asc" },
    select: { id: true },
  });
  const t1Ids = t1Questions.map((q) => q.id);
  if (t1Ids.length) {
    await upsertLiveTest({
      questionIds: t1Ids,
      timeLimitMinutes: 10,
      basePoints: 100,
      tier: "free",
      translations: {
        uz: {
          name: "Haftalik jonli attestatsiya turniri",
          description: "Rahbarlik kompetensiyalari bo'yicha jonli musobaqa.",
        },
        ru: {
          name: "Еженедельный живой турнир аттестации",
          description: "Живое соревнование по управленческим компетенциям.",
        },
        en: {
          name: "Weekly Live Attestation Tournament",
          description: "A live competition on leadership competencies.",
        },
      },
    });
  }

  // ===== PAYMENT SETTINGS (singleton) =====
  const psBefore = await prisma.paymentSettings.findUnique({ where: { id: "singleton" } });
  await prisma.paymentSettings.upsert({
    where: { id: "singleton" },
    create: {
      id: "singleton",
      cardNumber: "8600 0000 0000 0000",
      cardHolder: "MALAKA PRO",
      instructions:
        "Tarifni faollashtirish uchun ko'rsatilgan karta raqamiga to'lovni amalga oshiring va chek (skrinshot)ni yuklang. Admin 24 soat ichida tasdiqlaydi. Izohда tarif nomini ko'rsating.",
      priceStandart: 49000,
      pricePro: 99000,
    },
    update: {
      // Faqat bo'sh (placeholder) bo'lsa to'ldiramiz — jonli sozlamani buzmaymiz.
      ...(psBefore && psBefore.cardNumber
        ? {}
        : {
            cardNumber: "8600 0000 0000 0000",
            cardHolder: "MALAKA PRO",
            instructions:
              "Tarifni faollashtirish uchun ko'rsatilgan karta raqamiga to'lovni amalga oshiring va chek (skrinshot)ni yuklang. Admin 24 soat ichida tasdiqlaydi.",
            priceStandart: 49000,
            pricePro: 99000,
          }),
    },
  });
  if (!psBefore || !psBefore.cardNumber) created.paymentSettings = 1;

  // ─────────────── XULOSA ───────────────
  const totals = {
    modules: await prisma.module.count({ where: { isDeleted: false } }),
    tests: await prisma.test.count({ where: { isDeleted: false } }),
    questions: await prisma.question.count({ where: { isDeleted: false } }),
    options: await prisma.option.count({ where: { isDeleted: false } }),
    simulatorModules: await prisma.simulatorModule.count({ where: { isDeleted: false } }),
    simulators: await prisma.simulator.count({ where: { isDeleted: false } }),
    situations: await prisma.situation.count({ where: { isDeleted: false } }),
    choices: await prisma.choice.count({ where: { isDeleted: false } }),
    courses: await prisma.course.count({ where: { isDeleted: false } }),
    lessons: await prisma.lesson.count({ where: { isDeleted: false } }),
    materialModules: await prisma.materialModule.count({ where: { isDeleted: false } }),
    materialTopics: await prisma.materialTopic.count({ where: { isDeleted: false } }),
    materialFiles: await prisma.materialFile.count({ where: { isDeleted: false } }),
    liveTests: await prisma.liveTest.count({ where: { isDeleted: false } }),
    paymentSettings: await prisma.paymentSettings.count(),
  };
  console.log("Yangi yaratilgan (bu run):", JSON.stringify(created));
  console.log("DB jami (isDeleted=false):", JSON.stringify(totals, null, 2));
  console.log("Seed tugadi ✅");
}

main()
  .catch((e) => {
    console.error("SEED XATO:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
