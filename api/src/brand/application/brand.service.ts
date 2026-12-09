import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { strictBody } from "../../common/strict-body";
import { cleanText } from "../../shared/domain/text";
import { ASSET_KINDS, normalizeHandle, verifyHandle } from "../domain/brand";
import { BRAND_REPOSITORY, type BrandRepository } from "./brand.repository";

@Injectable()
export class BrandService {
  constructor(@Inject(BRAND_REPOSITORY) private readonly repo: BrandRepository) {}

  /** Public: active official assets only (no internal fields). */
  officialList() {
    return this.repo.listActiveOfficial();
  }

  async verify(input: unknown) {
    const assets = await this.repo.listActiveForVerify();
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
    // R2: find-then-create is not atomic; a parallel create of the same handle is refused by the DB unique index (kept as is).
    if (await this.repo.findByHandle(handle)) throw new ConflictException("Bu handle mavjud");
    return this.repo.create({ kind: b.kind as string, handle, title });
  }

  async setActive(id: string, body: unknown) {
    const b = strictBody(body, ["active"] as const);
    if (typeof b.active !== "boolean") throw new BadRequestException("active: boolean");
    const count = await this.repo.setActive(id, b.active);
    if (count !== 1) throw new NotFoundException("Topilmadi");
    return { id, active: b.active };
  }

  adminList() {
    return this.repo.listAll();
  }
}
