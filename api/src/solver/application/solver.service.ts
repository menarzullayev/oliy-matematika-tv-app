import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { composeEntitlements } from "../../shared/domain/entitlements";
import {
  MAX_IMAGE_BYTES,
  SolverFailedError,
  SolverUnavailableError,
  detectImage,
  runPipeline,
  type SolverProvider,
} from "../domain/solver";
import { SOLVER_PROVIDER } from "./solver.provider";
import { SOLVE_QUOTA, type SolveQuotaPort } from "./solve-quota.port";

/** Kunlik limit (tier bo'yicha). Env bilan sozlanadi; yo'q bo'lsa konservativ default. */
export function dailyLimit(tier: string): number {
  const env = (k: string, d: number) => {
    const n = Number(process.env[k]);
    return Number.isInteger(n) && n >= 0 ? n : d;
  };
  if (tier === "pro") return env("SOLVER_LIMIT_PRO", 30);
  if (tier === "standart") return env("SOLVER_LIMIT_STANDART", 10);
  return env("SOLVER_LIMIT_FREE", 3);
}

const DAY = 86_400_000;

@Injectable()
export class SolverService {
  constructor(
    @Inject(SOLVE_QUOTA) private readonly quota: SolveQuotaPort,
    @Inject(SOLVER_PROVIDER) private readonly provider: SolverProvider,
  ) {}

  private async tierOf(userId: string, now: Date): Promise<string> {
    const subs = await this.quota.activeSubscriptions(userId);
    return composeEntitlements(
      subs.map((s) => ({ tier: s.tier, startsAt: s.startedAt, expiresAt: s.expiresAt })),
      now,
    ).tier;
  }

  async solve(userId: string, body: unknown, now = new Date()) {
    if (body === null || typeof body !== "object" || Array.isArray(body))
      throw new BadRequestException("Tana obyekt bo'lishi kerak");
    const extra = Object.keys(body).filter((k) => k !== "imageBase64" && k !== "lang");
    if (extra.length)
      throw new BadRequestException(`Ruxsat etilmagan maydon(lar): ${extra.join(", ")}`);
    const b = body as { imageBase64?: unknown; lang?: unknown };
    if (typeof b.imageBase64 !== "string" || !b.imageBase64)
      throw new BadRequestException("imageBase64 majburiy");
    // base64 uzunligidan oldindan hajm cheklovi (dekodlashdan OLDIN)
    if (b.imageBase64.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 8)
      throw new BadRequestException("Rasm juda katta");
    const lang = b.lang === "ru" || b.lang === "en" ? b.lang : "uz";
    const image = Buffer.from(b.imageBase64.replace(/^data:[^,]*,/, ""), "base64");
    if (image.length === 0 || image.length > MAX_IMAGE_BYTES)
      throw new BadRequestException("Rasm hajmi noto'g'ri");
    const mime = detectImage(image);
    if (!mime) throw new BadRequestException("Faqat JPEG/PNG/WEBP rasm qabul qilinadi");

    const tier = await this.tierOf(userId, now);
    const limit = dailyLimit(tier);
    // Kvota: hisob + zaxira yozuv bitta atomar qadamda (parallel so'rovlar limitni aylanib o'tmasin)
    const log = await this.quota.reserve(userId, new Date(now.getTime() - DAY), limit);
    if (!log) throw new HttpException({ message: "Kunlik limit tugadi", tier, limit }, 429);

    try {
      const out = await runPipeline(this.provider, { image, mime, lang });
      await this.quota.complete(log.id, out.status, out.status === "solved" ? out.verified : false);
      return out;
    } catch (e) {
      await this.quota.fail(log.id); // kvotadan chiqadi
      if (e instanceof SolverUnavailableError) throw new ServiceUnavailableException(e.message);
      if (e instanceof SolverFailedError) throw new UnprocessableEntityException(e.message);
      throw new ServiceUnavailableException("Yechish vaqtincha ishlamayapti");
    }
  }
}
