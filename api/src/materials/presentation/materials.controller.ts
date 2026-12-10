import { Controller, Get, Headers, Param, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { FileAccessGuard } from "../../auth/presentation/file-access.guard";
import { MaterialsService, HttpResponseLike } from "../application/materials.service";

// Guard'lar route darajasida: metadata endpointlari — JWT; fayl STREAM esa
// header-siz brauzer navigatsiyasini ham qabul qiladigan FileAccessGuard (K1 fix).
@Controller()
export class MaterialsController {
  constructor(private readonly materials: MaterialsService) {}

  @UseGuards(JwtGuard)
  @Get("material-modules")
  list(@Req() req: { user: { sub: string } }, @Query("lang") lang = "uz") {
    return this.materials.list(req.user.sub, lang);
  }

  @UseGuards(JwtGuard)
  @Get("material-modules/:id")
  getModule(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Query("lang") lang = "uz",
  ) {
    return this.materials.getModule(req.user.sub, id, lang);
  }

  @UseGuards(JwtGuard)
  @Get("material-topics/:id")
  getTopic(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Query("lang") lang = "uz",
  ) {
    return this.materials.getTopic(req.user.sub, id, lang);
  }

  /**
   * Yuklab olish: `?token=&u=` bo'lsa signed token'ni tekshiradi + faylni STREAM qiladi
   * (header-siz brauzer navigatsiyasi); aks holda (Bearer) signed URL (JSON) qaytaradi.
   * Ikkalasida ham tier/demo serverда qayta gate qilinadi. Guard — FileAccessGuard (K1).
   */
  @UseGuards(FileAccessGuard)
  @Get("files/:id/download")
  async download(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Query("token") token: string | undefined,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: false }) res: HttpResponseLike,
  ) {
    if (token) {
      await this.materials.streamFile(req.user.sub, id, token, res, range);
      return;
    }
    const payload = await this.materials.getDownloadUrl(req.user.sub, id);
    res.json({ status_code: 200, data: payload, message: "OK" });
  }

  /**
   * [gibrid] Telegram-yetkazish video/media'ni foydalanuvchi chatiga yuboradi
   * (deliverVia=telegram). Kirish serverда tekshiriladi (kanal a'zosi YOKI premium).
   */
  @UseGuards(JwtGuard)
  @Post("files/:id/deliver")
  deliver(@Req() req: { user: { sub: string } }, @Param("id") id: string) {
    return this.materials.deliverToTelegram(req.user.sub, id);
  }
}
