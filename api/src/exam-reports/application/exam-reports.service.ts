import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { strictBody } from "../../common/strict-body";
import { cleanText, dedupeKey } from "../../shared/domain/text";
import { canReview, validateReport } from "../domain/moderation";
import { EXAM_REPORTS_REPOSITORY, type ExamReportsRepository } from "./exam-reports.repository";

const DAILY_LIMIT = 10; // per user per day (spam guard)
const DAY = 86_400_000;

@Injectable()
export class ExamReportsService {
  constructor(@Inject(EXAM_REPORTS_REPOSITORY) private readonly repo: ExamReportsRepository) {}

  async submit(userId: string, body: unknown, now = new Date()) {
    const b = strictBody(body, ["examName", "text"] as const);
    const v = validateReport(b);
    if (!v.ok) throw new BadRequestException(v.error);
    const out = await this.repo.submitWithDailyLimit({
      userId,
      examName: v.examName,
      text: v.text,
      dedupeKey: dedupeKey(v.text),
      windowStart: new Date(now.getTime() - DAY),
      dailyLimit: DAILY_LIMIT,
    });
    if (out.kind === "limit") throw new HttpException({ message: "Kunlik limit tugadi" }, 429);
    if (out.kind === "duplicate")
      throw new HttpException({ message: "Bu savol allaqachon yuborilgan" }, 409);
    return { id: out.row.id, status: out.row.status }; // internal fields are not returned
  }

  /** The user's own submissions (with status). */
  mine(userId: string) {
    return this.repo.findMine(userId);
  }

  /** Public list: approved ONLY; no submitter identity or internal fields. */
  publicList(examName?: string) {
    return this.repo.findApprovedPublic(examName ? cleanText(examName).slice(0, 80) : undefined);
  }

  // ---------- admin ----------
  adminList(status?: string) {
    return this.repo.listForAdmin(status);
  }

  async review(adminId: string, id: string, body: unknown) {
    const b = strictBody(body, ["status", "note"] as const);
    const to = typeof b.status === "string" ? b.status : "";
    const note = typeof b.note === "string" ? cleanText(b.note).slice(0, 500) : null;
    const cur = await this.repo.findById(id);
    if (!cur) throw new NotFoundException("Yozuv topilmadi");
    if (!canReview(cur.status, to))
      throw new BadRequestException(`O'tish mumkin emas: ${cur.status} -> ${to || "?"}`);
    // Atomic: only if the status is still what we read (guards concurrent reviews)
    const ok = await this.repo.reviewIfStatusUnchanged({
      id,
      fromStatus: cur.status,
      toStatus: to,
      reviewedBy: adminId,
      reviewNote: note,
      reviewedAt: new Date(),
    });
    if (!ok) throw new BadRequestException("Yozuv boshqa tomonidan o'zgartirildi");
    return { id, status: to };
  }
}
