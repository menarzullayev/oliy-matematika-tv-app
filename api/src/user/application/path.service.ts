import { Inject, Injectable } from "@nestjs/common";
import {
  USER_REPOSITORY,
  type ModuleRow,
  type TranslationRow,
  type UserRepository,
} from "./user.repository";

/**
 * [№17] Tayyorgarlik yo'li — modul kesimida vertikal ketma-ketlik:
 *   material → dars → test → simulyator
 * Halollik qoidalari:
 *  - har node holati REAL progressdan (LessonAttempt / Attempt / SimulatorAttempt);
 *  - kontent yo'q bo'lsa node UMUMAN ko'rsatilmaydi (soxta "tez orada" yo'q);
 *  - qulflash faqat oldingi node tugallanmaganida (birinchi tugallanmagan = active);
 *  - premium node'lar ochiq belgilanadi (locked: "premium").
 */

type NodeKind = "material" | "lesson" | "test" | "simulator";
type NodeState = "done" | "active" | "locked" | "premium";

export interface PathNode {
  kind: NodeKind;
  id: string;
  title: string;
  state: NodeState;
  meta?: string;
}

function tr<T extends TranslationRow>(arr: T[], lang: string): T | undefined {
  return arr.find((x) => x.lang === lang) ?? arr.find((x) => x.lang === "uz") ?? arr[0];
}

@Injectable()
export class PathService {
  constructor(@Inject(USER_REPOSITORY) private readonly repo: UserRepository) {}

  /** Foydalanuvchi premium/admin ekanini aniqlaydi (paywall belgilash uchun). */
  private async hasPremium(userId: string): Promise<boolean> {
    const u = await this.repo.findUserAccess(userId);
    return u?.role === "admin" || u?.role === "superadmin" || u?.isPremium === true;
  }

  /**
   * Modul bo'yicha yo'l. moduleId berilmasa — foydalanuvchining eng zaif (yoki
   * birinchi faol) moduli tanlanadi. Bo'sh modul → { nodes: [] } halol holat.
   */
  async path(userId: string, lang: string, moduleId?: string) {
    const premium = await this.hasPremium(userId);
    const mod = moduleId
      ? await this.repo.findActiveModule(moduleId)
      : await this.pickModule(userId, lang);
    if (!mod) return { module: null, nodes: [] as PathNode[], progress: 0 };

    const [mat, course, tests, sim] = await Promise.all([
      // MaterialModule Module'ga bog'lanmagan — kategoriya bo'yicha moslashtiriladi
      this.repo.findFirstMaterialInCategory(mod.category),
      this.repo.findFirstCourseForModule(mod.id),
      this.repo.listTestsForModule(mod.id),
      this.repo.findFirstActiveSimulator(),
    ]);

    // Real progress
    const [doneLessons, doneTests, doneSims] = await Promise.all([
      this.repo.listCompletedLessonIds(userId),
      this.repo.listCompletedTestBests(userId),
      this.repo.listCompletedSimulatorIds(userId),
    ]);
    const lessonDone = new Set(doneLessons.map((x) => x.lessonId));
    const testBest = new Map<string, number>();
    for (const a of doneTests) {
      if (!a.testId) continue;
      testBest.set(a.testId, Math.max(testBest.get(a.testId) ?? 0, a.percentage));
    }
    const simDone = new Set(doneSims.map((x) => x.simulatorId));

    const raw: {
      kind: NodeKind;
      id: string;
      title: string;
      done: boolean;
      gated: boolean;
      meta?: string;
    }[] = [];

    if (mat) {
      raw.push({
        kind: "material",
        id: mat.id,
        title: tr(mat.translations, lang)?.name ?? "",
        // Material o'qish tugatilishi kuzatilmaydi — ochiq holat: har doim "bajarildi"
        // deb belgilamaymiz, faqat birinchi qadam sifatida "active" bo'ladi va o'tiladi.
        done: false,
        gated: mat.tier !== "free" && !mat.isDemo,
        meta: `${mat._count.topics}`,
      });
    }
    for (const l of course?.lessons ?? []) {
      raw.push({
        kind: "lesson",
        id: l.id,
        title: tr(l.translations, lang)?.title ?? "",
        done: lessonDone.has(l.id),
        gated: l.tier !== "free",
      });
    }
    for (const t of tests) {
      const best = testBest.get(t.id);
      raw.push({
        kind: "test",
        id: t.id,
        title: tr(t.translations, lang)?.title ?? "",
        done: best != null && best >= t.passScore,
        gated: t.tier !== "free" && !t.isDemo,
        meta: best != null ? String(best) : undefined,
      });
    }
    if (sim) {
      raw.push({
        kind: "simulator",
        id: sim.id,
        title: tr(sim.translations, lang)?.name ?? "",
        done: simDone.has(sim.id),
        gated: sim.tier !== "free" && !sim.isDemo,
      });
    }

    // Yagona faol node: birinchi tugallanmagan; undan keyingilari qulflangan.
    let activeUsed = false;
    const nodes: PathNode[] = raw.map((n) => {
      let state: NodeState;
      if (n.kind === "material") {
        // [C2/O8] Material — ixtiyoriy ma'lumot manbai, o'qish kuzatilmaydi.
        // PASS-THROUGH: doim ochiq (active), lekin yagona "active" slotini band
        // qilmaydi va keyingi qadamni bloklamaydi (aks holda widget 1-qadamda
        // muzlab qolardi). Progressga ham kirmaydi.
        state = n.gated && !premium ? "premium" : "active";
      } else if (n.done) state = "done";
      else if (!activeUsed) {
        activeUsed = true;
        state = n.gated && !premium ? "premium" : "active";
      } else state = n.gated && !premium ? "premium" : "locked";
      return { kind: n.kind, id: n.id, title: n.title, state, meta: n.meta };
    });
    // Progress — baholanadigan node'lardan (material ixtiyoriy, hisobga olinmaydi).
    const gradable = nodes.filter((n) => n.kind !== "material");
    const doneCount = gradable.filter((n) => n.state === "done").length;
    return {
      module: { id: mod.id, name: tr(mod.translations, lang)?.name ?? "" },
      nodes,
      progress: gradable.length ? Math.round((doneCount / gradable.length) * 100) : 0,
    };
  }

  /** Eng zaif (yoki birinchi kontentli) modul — halol tanlov, fabrikatsiya yo'q. */
  private async pickModule(userId: string, _lang: string): Promise<ModuleRow | null> {
    const logs = await this.repo.listRealAnswerLogs(userId);
    const agg = new Map<string, { total: number; correct: number }>();
    for (const l of logs) {
      const mid = l.attempt.test?.moduleId;
      if (!mid) continue;
      const a = agg.get(mid) ?? { total: 0, correct: 0 };
      a.total += 1;
      if (l.isCorrect) a.correct += 1;
      agg.set(mid, a);
    }
    const weakest = [...agg.entries()]
      .filter(([, v]) => v.total >= 5)
      .sort((a, b) => a[1].correct / a[1].total - b[1].correct / b[1].total)[0]?.[0];
    if (weakest) {
      const m = await this.repo.findActiveModule(weakest);
      if (m) return m;
    }
    return this.repo.findFirstModuleWithTests();
  }
}
