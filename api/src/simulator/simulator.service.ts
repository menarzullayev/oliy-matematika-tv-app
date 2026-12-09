import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  applyEffects,
  computeArchetype,
  computeRank,
  computeScoreFromStats,
  initStats,
  pickI18n,
  type ArchetypeDef,
  type RankDef,
  type StatDef,
  type StatEffects,
  type StatMap,
} from "./scoring";

function tr<T extends { lang: string }>(arr: T[], lang: string): T | undefined {
  return arr.find((x) => x.lang === lang) ?? arr.find((x) => x.lang === "uz") ?? arr[0];
}

/** [O4] Ko'rsatkich/daraja yorliqlarini joriy tilda tanlab, klientga STRING beradi. */
function localizeStats(stats: StatDef[], lang: string): StatDef[] {
  return stats.map((s) => ({ ...s, label: pickI18n(s.label, lang) }));
}
function localizeRanks(ranks: RankDef[], lang: string): RankDef[] {
  return ranks.map((r) => ({ ...r, name: pickI18n(r.name, lang), desc: pickI18n(r.desc, lang) }));
}
/** [psycho] Arxetip yorliqlarini joriy tilda tanlab, klientga STRING beradi. */
function localizeArchetype(a: ArchetypeDef, lang: string) {
  return {
    key: a.key,
    name: pickI18n(a.name, lang),
    emoji: a.emoji ?? "",
    desc: pickI18n(a.desc, lang),
    strengths: pickI18n(a.strengths, lang),
    growth: pickI18n(a.growth, lang),
  };
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

@Injectable()
export class SimulatorService {
  constructor(private readonly prisma: PrismaService) {}

  /** mode="sim" (Simulyator) yoki "psycho" (arxetip profil) — hub ularni alohida ro'yxatlaydi. */
  async list(lang: string, mode = "sim") {
    const sims = await this.prisma.simulator.findMany({
      where: { isDeleted: false, isActive: true, mode },
      include: { translations: true, _count: { select: { situations: true } } },
      orderBy: { order: "asc" },
    });
    return sims.map((s) => ({
      id: s.id,
      mode: s.mode,
      name: tr(s.translations, lang)?.name ?? "",
      description: tr(s.translations, lang)?.description ?? "",
      tier: s.tier,
      isDemo: s.isDemo,
      color: s.color,
      passPercent: s.passPercent,
      stats: localizeStats(parseJson<StatDef[]>(s.stats, []), lang),
      ranks: localizeRanks(parseJson<RankDef[]>(s.ranks, []), lang),
      ranksCount: parseJson<RankDef[]>(s.ranks, []).length,
      archetypesCount: parseJson<ArchetypeDef[]>(s.archetypes, []).length,
      situationCount: s._count.situations,
    }));
  }

  /** Simulyator detali — TANLOVLARDA statEffects YO'Q (server-only, adolat). */
  async getSimulator(id: string, lang: string) {
    const sim = await this.prisma.simulator.findFirst({
      where: { id, isDeleted: false },
      include: {
        translations: true,
        situations: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: {
            translations: true,
            choices: {
              where: { isDeleted: false },
              orderBy: { order: "asc" },
              include: { translations: true },
            },
          },
        },
      },
    });
    if (!sim) throw new NotFoundException("Simulyator topilmadi");
    return {
      id: sim.id,
      mode: sim.mode,
      name: tr(sim.translations, lang)?.name ?? "",
      introText: tr(sim.translations, lang)?.introText ?? "",
      description: tr(sim.translations, lang)?.description ?? "",
      tier: sim.tier,
      isDemo: sim.isDemo,
      color: sim.color,
      passPercent: sim.passPercent,
      stats: localizeStats(parseJson<StatDef[]>(sim.stats, []), lang), // [O4] i18n
      ranks: localizeRanks(parseJson<RankDef[]>(sim.ranks, []), lang), // [O4] i18n
      ranksCount: parseJson<RankDef[]>(sim.ranks, []).length, // [P9] daraja soni
      // [psycho] Mumkin bo'lgan arxetiplar (nom/emoji/tavsif) — intro preview uchun.
      // strengths/growth bu yerda YO'Q; ular faqat yakuniy natijada beriladi.
      archetypes: parseJson<ArchetypeDef[]>(sim.archetypes, []).map((a) => ({
        key: a.key,
        name: pickI18n(a.name, lang),
        emoji: a.emoji ?? "",
        desc: pickI18n(a.desc, lang),
      })),
      situationCount: sim.situations.length,
    };
  }

  /** Nth stsenariy (0-indeksli tartib bo'yicha) + tanlovlar — statEffects YUBORILMAYDI. */
  private async situationAt(simulatorId: string, index: number, lang: string) {
    const situations = await this.prisma.situation.findMany({
      where: { simulatorId, isDeleted: false },
      orderBy: { order: "asc" },
      include: {
        translations: true,
        choices: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
    const total = situations.length;
    const situation = situations[index];
    if (!situation) return { situation: null, index, total };
    return {
      situation: {
        id: situation.id,
        order: situation.order,
        index,
        content: tr(situation.translations, lang)?.content ?? "",
        choices: situation.choices.map((c) => ({
          id: c.id,
          text: tr(c.translations, lang)?.text ?? "",
          order: c.order,
        })),
      },
      index,
      total,
    };
  }

  async startAttempt(userId: string, simulatorId: string, lang: string) {
    const sim = await this.prisma.simulator.findFirst({
      where: { id: simulatorId, isDeleted: false },
    });
    if (!sim) throw new NotFoundException("Simulyator topilmadi");
    // [FIX-1] Paywall — server fail-closed
    if (sim.tier !== "free" && !sim.isDemo) {
      const u = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { isPremium: true, role: true },
      });
      const allowed = u?.role === "admin" || u?.role === "superadmin" || u?.isPremium === true;
      if (!allowed) throw new ForbiddenException("Bu simulyator premium — tarifni yangilang");
    }
    const statDefs = parseJson<StatDef[]>(sim.stats, []);
    const initial = initStats(statDefs);
    const attempt = await this.prisma.simulatorAttempt.create({
      data: {
        userId,
        simulatorId,
        stats: JSON.stringify(initial),
        status: "in_progress",
      },
    });
    const first = await this.situationAt(simulatorId, 0, lang);
    return {
      attemptId: attempt.id,
      startedAt: attempt.startedAt,
      stats: initial,
      // [O4-fix] statDefs LOKALIZATSIYALANGAN bo'lishi SHART — xom `label` i18n obyekti
      // ({uz,ru,en,kk}) klientga borsa React uni render qilolmaydi (error #31 → oq ekran).
      statDefs: localizeStats(statDefs, lang),
      situation: first.situation,
      index: first.index,
      total: first.total,
      done: first.situation === null,
    };
  }

  /** Tanlov — server statEffects'ni QO'LLAYDI (client statEffects yubormaydi). */
  async choose(
    userId: string,
    attemptId: string,
    situationId: string,
    choiceId: string,
    lang: string,
  ) {
    const attempt = await this.prisma.simulatorAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    if (attempt.status !== "in_progress") throw new BadRequestException("Urinish tugagan");

    const choice = await this.prisma.choice.findFirst({
      where: { id: choiceId, situationId, isDeleted: false },
      include: { situation: true },
    });
    if (!choice) throw new BadRequestException("Tanlov topilmadi");
    if (choice.situation.simulatorId !== attempt.simulatorId) {
      throw new BadRequestException("Tanlov bu simulyatorga tegishli emas");
    }

    // [P6] Idempotentlik: bir vaziyatni faqat BIR marta baholaymiz. Qayta submit
    // (double-tap/retry) effektni QAYTA qo'llamaydi (stat/rank farming oldi olinadi).
    const answered = parseJson<string[]>(attempt.answeredSituations, []);
    const current = parseJson<StatMap>(attempt.stats, {});
    let nextStats = current;
    if (!answered.includes(situationId)) {
      const effects = parseJson<StatEffects>(choice.statEffects, {});
      nextStats = applyEffects(current, effects);
      await this.prisma.simulatorAttempt.update({
        where: { id: attemptId },
        data: {
          stats: JSON.stringify(nextStats),
          answeredSituations: JSON.stringify([...answered, situationId]),
        },
      });
    }

    // Keyingi stsenariyni tartib bo'yicha aniqlash.
    const ordered = await this.prisma.situation.findMany({
      where: { simulatorId: attempt.simulatorId, isDeleted: false },
      orderBy: { order: "asc" },
      select: { id: true },
    });
    const currentIdx = ordered.findIndex((s) => s.id === situationId);
    const nextIdx = currentIdx + 1;
    const next = await this.situationAt(attempt.simulatorId, nextIdx, lang);

    return {
      stats: nextStats,
      situation: next.situation,
      index: next.index,
      total: next.total,
      done: next.situation === null,
    };
  }

  async finish(userId: string, attemptId: string, lang = "uz") {
    const attempt = await this.prisma.simulatorAttempt.findUnique({
      where: { id: attemptId },
      include: { simulator: true },
    });
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();

    const stats = parseJson<StatMap>(attempt.stats, {});
    const statDefsLoc = localizeStats(parseJson<StatDef[]>(attempt.simulator?.stats, []), lang);
    const isCompleted = attempt.status === "completed";

    // ─── [psycho] Arxetip profil — BALL/DARAJA yo'q, "to'g'ri javob yo'q" ───
    if (attempt.simulator?.mode === "psycho") {
      const archetypeDefs = parseJson<ArchetypeDef[]>(attempt.simulator?.archetypes, []);
      const archetype = computeArchetype(stats, archetypeDefs);
      // DB'ga arxetip KALITI saqlanadi (score psycho'da ma'nosiz → 0).
      if (!isCompleted) {
        await this.prisma.simulatorAttempt.update({
          where: { id: attemptId },
          data: {
            status: "completed",
            finishedAt: new Date(),
            score: 0,
            rank: archetype?.key ?? null,
          },
        });
      }
      return {
        attemptId: attempt.id,
        mode: "psycho" as const,
        traits: stats,
        statDefs: statDefsLoc, // trait yorliqlari (bar/radar uchun)
        archetype: archetype ? localizeArchetype(archetype, lang) : null,
        status: "completed",
      };
    }

    // ─── [sim] Klassik simulyator — ball + daraja ───
    const ranks = parseJson<RankDef[]>(attempt.simulator?.ranks, []);
    const score = computeScoreFromStats(stats);
    const rank = computeRank(score, ranks);
    // [O4] rank nomi i18n bo'lishi mumkin — DB'ga uz saqlanadi, klientga joriy til.
    const rankNameUz = rank ? pickI18n(rank.name, "uz") : null;

    // [O3] Status-guard: allaqachon tugatilgan urinishni QAYTA finish qilmaymiz —
    // aks holda `finishedAt`ni har kuni yangilab streak/faoliyat farming qilinardi.
    if (!isCompleted) {
      await this.prisma.simulatorAttempt.update({
        where: { id: attemptId },
        data: { status: "completed", finishedAt: new Date(), score, rank: rankNameUz },
      });
    }

    return {
      attemptId: attempt.id,
      mode: "sim" as const,
      stats,
      statDefs: statDefsLoc, // [FIX-7/O4]
      score,
      rank: rank
        ? {
            name: pickI18n(rank.name, lang),
            emoji: rank.emoji ?? "",
            desc: pickI18n(rank.desc, lang),
          }
        : null,
      status: "completed",
    };
  }

  async result(userId: string, attemptId: string, lang = "uz") {
    const attempt = await this.prisma.simulatorAttempt.findUnique({
      where: { id: attemptId },
      include: { simulator: true },
    });
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    const stats = parseJson<StatMap>(attempt.stats, {});

    if (attempt.simulator?.mode === "psycho") {
      // [psycho] Saqlangan arxetip KALITINI to'liq ta'rifga qayta hal qilamiz.
      const defs = parseJson<ArchetypeDef[]>(attempt.simulator?.archetypes, []);
      const def = defs.find((a) => a.key === attempt.rank) ?? computeArchetype(stats, defs);
      return {
        attemptId: attempt.id,
        mode: "psycho" as const,
        traits: stats,
        statDefs: localizeStats(parseJson<StatDef[]>(attempt.simulator?.stats, []), lang),
        archetype: def ? localizeArchetype(def, lang) : null,
        status: attempt.status,
        startedAt: attempt.startedAt,
        finishedAt: attempt.finishedAt,
      };
    }

    return {
      attemptId: attempt.id,
      mode: "sim" as const,
      stats,
      score: attempt.score,
      rank: attempt.rank,
      status: attempt.status,
      startedAt: attempt.startedAt,
      finishedAt: attempt.finishedAt,
    };
  }

  async myAttempts(userId: string, lang = "uz") {
    const attempts = await this.prisma.simulatorAttempt.findMany({
      where: { userId },
      orderBy: { startedAt: "desc" },
      take: 50,
      include: { simulator: { include: { translations: true } } },
    });
    return attempts.map((a) => {
      const mode = a.simulator?.mode ?? "sim";
      // [psycho] `rank` arxetip kalitini saqlaydi → tarixда lokalizatsiyalangan nom.
      let rankLabel = a.rank;
      if (mode === "psycho") {
        const def = parseJson<ArchetypeDef[]>(a.simulator?.archetypes, []).find(
          (x) => x.key === a.rank,
        );
        rankLabel = def ? pickI18n(def.name, lang) : a.rank;
      }
      return {
        attemptId: a.id,
        mode,
        // [P17] Nom foydalanuvchi tilida (ilgari qattiq "uz").
        simulatorName: tr(a.simulator?.translations ?? [], lang)?.name ?? "Simulyator",
        score: a.score,
        rank: rankLabel,
        status: a.status,
        startedAt: a.startedAt,
        finishedAt: a.finishedAt,
      };
    });
  }
}
