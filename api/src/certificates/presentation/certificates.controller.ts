import { Body, Controller, Get, Param, Post, Req, Res, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { CertificatesService } from "../application/certificates.service";

/** Express Response'ning bizga kerak minimal qismi. */
interface PdfResponseLike {
  setHeader(name: string, value: string): void;
  end(data?: Buffer): void;
}

@Controller("certificates")
export class CertificatesController {
  constructor(private readonly certs: CertificatesService) {}

  @UseGuards(JwtGuard)
  @Post()
  issue(
    @Req() req: { user: { sub: string } },
    @Body() dto: Parameters<CertificatesService["issue"]>[1],
  ) {
    return this.certs.issue(req.user.sub, dto ?? {});
  }

  @UseGuards(JwtGuard)
  @Get("mine")
  mine(@Req() req: { user: { sub: string } }) {
    return this.certs.mine(req.user.sub);
  }

  @UseGuards(JwtGuard)
  @Get(":id/pdf")
  async pdf(
    @Req() req: { user: { sub: string } },
    @Param("id") id: string,
    @Res({ passthrough: false }) res: PdfResponseLike,
  ) {
    await this.certs.streamPdf(req.user.sub, id, res);
  }

  /** PUBLIC — auth YO'Q. Kod bo'yicha sertifikatni tekshiradi [ADR-0011]. */
  @Get(":code/verify")
  verify(@Param("code") code: string) {
    return this.certs.verify(code);
  }

  /**
   * PUBLIC — sertifikat QR'i PNG sifatida (№7: Story ulashish uchun media URL).
   * QR faqat public verify sahifasiga ishora qiladi — sir oshkor bo'lmaydi.
   */
  @Get(":code/qr.png")
  async qrPng(
    @Param("code") code: string,
    @Res({ passthrough: false }) res: PdfResponseLike & { statusCode: number },
  ) {
    const png = await this.certs.qrPng(code);
    if (!png) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.end(png);
  }
}
