import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomBytes } from "crypto";
import { USER_REPOSITORY, type ScoreRow, type UserRepository } from "./user.repository";

/**
 * [№22] Jamoa/maktab musobaqasi + [№25] Liga tizimi.
 * Halollik: jamoa balli — a'zolarning REAL yakunlangan (mashq bo'lmagan) urinishlari
 * ballari yig'indisi; a'zo yo'q bo'lsa 0 (soxta ko'rsatkich yo'q).
 * [№25] Liga — feature flag (LEAGUES_ENABLED). Faol baza chegaradan oshmaguncha
 * o'chirilgan bo'ladi: yolg'on "divizion" ko'rsatilmaydi.
 */

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // chalkash belgilarsiz
const MEMBER_LIMIT = 200;

/** [№25] Divizionlar — ball chegaralari bilan. */
const DIVISIONS = [
  { key: "bronze", min: 0 },
  { key: "silver", min: 300 },
  { key: "gold", min: 900 },
  { key: "diamond", min: 2000 },
];

@Injectable()
export class GroupService {
  constructor(@Inject(USER_REPOSITORY) private readonly repo: UserRepository) {}

  private genCode(): string {
    const b = randomBytes(6);
    return [...b].map((x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join("");
  }

  /** Jamoa yaratish — foydalanuvchi egasiga aylanadi va avtomatik a'zo bo'ladi. */
  async create(userId: string, name: string) {
    const clean = (name ?? "").trim();
    if (clean.length < 2) throw new BadRequestException("Jamoa nomi juda qisqa");
    let code = this.genCode();
    for (let i = 0; i < 5; i++) {
      const dup = await this.repo.findGroupByCode(code);
      if (!dup) break;
      code = this.genCode();
    }
    const g = await this.repo.createGroup(clean, code, userId);
    return { id: g.id, name: g.name, code: g.code };
  }

  /** Kod bilan qo'shilish. */
  async join(userId: string, code: string) {
    const g = await this.repo.findGroupByCodeWithCount((code ?? "").trim().toUpperCase());
    if (!g) throw new NotFoundException("Jamoa topilmadi");
    if (g._count.members >= MEMBER_LIMIT) throw new BadRequestException("Jamoa to'lgan");
    const exists = await this.repo.findGroupMember(g.id, userId);
    if (exists) return { id: g.id, name: g.name, code: g.code, joined: false };
    await this.repo.addGroupMember(g.id, userId);
    return { id: g.id, name: g.name, code: g.code, joined: true };
  }

  async leave(userId: string, groupId: string) {
    const g = await this.repo.findGroupById(groupId);
    if (!g) throw new NotFoundException("Jamoa topilmadi");
    if (g.ownerId === userId) throw new ForbiddenException("Ega jamoani tark eta olmaydi");
    await this.repo.removeGroupMember(groupId, userId);
    return { left: true };
  }

  /** Foydalanuvchining jamoasi + a'zolar reytingi (real ball) + jamoa o'rni. */
  async myGroup(userId: string) {
    const membership = await this.repo.findFirstGroupMembership(userId);
    if (!membership) return { group: null };
    const g = membership.group;
    const members = await this.repo.listGroupMembers(g.id);
    const scores = await this.scoresFor(members.map((m) => m.userId));
    const rows = members
      .map((m) => ({
        userId: m.userId,
        fullName: m.user.fullName,
        score: scores.get(m.userId) ?? 0,
      }))
      .sort((a, b) => b.score - a.score)
      .map((r, i) => ({ ...r, rank: i + 1 }));
    const total = rows.reduce((s, r) => s + r.score, 0);
    return {
      group: {
        id: g.id,
        name: g.name,
        code: g.ownerId === userId ? g.code : null, // kodni faqat ega ko'radi
        isOwner: g.ownerId === userId,
        memberCount: rows.length,
        totalScore: total,
        ...this.divisionOf(total),
      },
      members: rows,
    };
  }

  /** Jamoalar reytingi — a'zolar real ballari yig'indisi bo'yicha. */
  async leaderboard(limit = 20) {
    const groups = await this.repo.listGroupsWithMembers(100);
    if (!groups.length) return { groups: [] };
    const allIds = [...new Set(groups.flatMap((g) => g.members.map((m) => m.userId)))];
    const scores = await this.scoresFor(allIds);
    const rows = groups
      .map((g) => ({
        id: g.id,
        name: g.name,
        memberCount: g.members.length,
        totalScore: g.members.reduce((s, m) => s + (scores.get(m.userId) ?? 0), 0),
      }))
      .sort((a, b) => b.totalScore - a.totalScore)
      .slice(0, limit)
      .map((r, i) => ({ ...r, rank: i + 1 }));
    return { groups: rows };
  }

  /** Real ballar: yakunlangan, mashq bo'lmagan urinishlar score yig'indisi. */
  private async scoresFor(userIds: string[]): Promise<Map<string, number>> {
    if (!userIds.length) return new Map();
    const rows: ScoreRow[] = await this.repo.listRankScoresFor(userIds);
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.userId, (m.get(r.userId) ?? 0) + r.score);
    return m;
  }

  /**
   * [№25] Divizion — feature flag bilan. O'chirilgan bo'lsa `division: null`
   * qaytadi va client hech narsa ko'rsatmaydi (yolg'on liga yo'q).
   */
  private divisionOf(totalScore: number) {
    if (process.env.LEAGUES_ENABLED !== "1")
      return { division: null as string | null, nextDivisionAt: null as number | null };
    let cur = DIVISIONS[0];
    for (const d of DIVISIONS) if (totalScore >= d.min) cur = d;
    const next = DIVISIONS.find((d) => d.min > totalScore);
    return { division: cur.key, nextDivisionAt: next ? next.min : null };
  }
}
