import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { strictBody } from "../common/strict-body";
import { cleanText } from "../shared/domain/moderation";
import { ASSET_KINDS, normalizeHandle, verifyHandle } from "./brand";

@Injectable()
export class BrandService {
  constructor(private readonly prisma: PrismaService) {}

  /** Public: active official assets only (no internal fields). */
  officialList() {
    return this.prisma.brandAsset.findMany({
      where: { active: true },
      orderBy: { createdAt: "asc" },
      select: { kind: true, handle: true, title: true },
    });
  }

  async verify(input: unknown) {
    const assets = await this.prisma.brandAsset.findMany({ where: { active: true } });
    return verifyHandle(input, assets);
  }

  async create(body: unknown) {
    const b = strictBody(body, ["kind", "handle", "title"] as const);
    if (!ASSET_KINDS.includes(b.kind as never))
      throw new BadRequestException("kind: channel | group | bot");
    const handle = normalizeHandle(b.handle);
    if (!handle) throw new BadRequestException("handle: noto'g'ri Telegram username");
    if (typeof b.title !== "string") throw new BadRequestException("title kerak");
    const title = cleanText(b.title).replace(/\n/g, " ");
    if (title.length < 2 || title.length > 80) throw new BadRequestException("title: 2..80 belgi");
    if (await this.prisma.brandAsset.findUnique({ where: { handle } }))
      throw new ConflictException("Bu handle mavjud");
    return this.prisma.brandAsset.create({ data: { kind: b.kind as string, handle, title } });
  }

  async setActive(id: string, body: unknown) {
    const b = strictBody(body, ["active"] as const);
    if (typeof b.active !== "boolean") throw new BadRequestException("active: boolean");
    const r = await this.prisma.brandAsset.updateMany({
      where: { id },
      data: { active: b.active },
    });
    if (r.count !== 1) throw new NotFoundException("Topilmadi");
    return { id, active: b.active };
  }

  adminList() {
    return this.prisma.brandAsset.findMany({ orderBy: { createdAt: "asc" } });
  }
}
