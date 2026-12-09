import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { strictBody } from "../../common/strict-body";
import { cleanText, dedupeKey } from "../../shared/domain/moderation";
import {
  DAILY_SUGGEST_LIMIT,
  DAY_MS,
  SUGGEST_FIELDS,
  likeSafe,
  validateProblem,
} from "../domain/problem";
import { LIBRARY_REPOSITORY, type LibraryRepository } from "./library.repository";

/** Problem library (REQ-006 / FEAT-006): approved-only public search; user suggestions are moderated. */
@Injectable()
export class LibraryService {
  constructor(@Inject(LIBRARY_REPOSITORY) private readonly repo: LibraryRepository) {}

  async suggest(userId: string, body: unknown, now = new Date()) {
    const v = validateProblem(strictBody(body, SUGGEST_FIELDS));
    if (typeof v === "string") throw new BadRequestException(v);
    const out = await this.repo.suggestIfAllowed({
      problem: v,
      dedupeKey: dedupeKey(v.statement),
      userId,
      since: new Date(now.getTime() - DAY_MS),
      limit: DAILY_SUGGEST_LIMIT,
    });
    if (out === "limit") throw new HttpException({ message: "Kunlik limit tugadi" }, 429);
    if (out === "dup") throw new ConflictException("Bu masala allaqachon mavjud");
    return out;
  }

  search(q?: string, topic?: string, page = 1) {
    const p = Math.max(1, Math.min(100, Math.floor(Number(page)) || 1));
    return this.repo.searchApproved({
      topic: topic ? cleanText(topic).slice(0, 60) : undefined,
      needle: q ? likeSafe(q) : "",
      page: p,
    });
  }

  // ---------- admin ----------
  adminList(status?: string) {
    return this.repo.listByStatus(status);
  }

  async review(adminId: string, id: string, body: unknown) {
    const b = strictBody(body, ["status"] as const);
    const to = b.status;
    if (to !== "approved" && to !== "rejected")
      throw new BadRequestException("status: approved | rejected");
    const r = await this.repo.markReviewed(id, to, adminId);
    if (r === "ok") return { id, status: to };
    if (r === "missing") throw new NotFoundException("Topilmadi");
    throw new BadRequestException("Yozuv allaqachon ko'rib chiqilgan");
  }
}
