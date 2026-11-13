import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { join } from "path";
import PDFDocument from "pdfkit";
import { toBuffer as qrToBuffer, toDataURL as qrToDataURL } from "qrcode";
import { PrismaService } from "../prisma/prisma.service";
import { isPracticeKind } from "../common/kinds";
import { STORAGE_PROVIDER, StorageProvider } from "../storage/storage.provider";
import { generateCode, isValidCodeFormat, verifyUrl } from "./code";

interface IssueDto {
  attemptId?: string;
  title?: string;
}

/** Sertifikat berish uchun minimal o'tish foizi. */
const PASS_PERCENT = Number(process.env.CERT_PASS_PERCENT ?? 60);

@Injectable()
export class CertificatesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /** Takrorlanmas kod yasaydi (DB tekshiruvi bilan, bir necha urinish). */
  private async uniqueCode(): Promise<string> {
    for (let i = 0; i < 10; i++) {
      const code = generateCode();
      const existing = await this.prisma.certificate.findUnique({
        where: { code },
      });
      if (!existing) return code;
    }
    throw new BadRequestException("Kod yaratib bo'lmadi (urinishlar tugadi)");
  }

  /**
   * Joriy foydalanuvchi uchun sertifikat beradi. `attemptId` berilsa — o'sha
   * urinish o'tgan (PASS_PERCENT) bo'lishi shart. PDF (QR bilan) StorageProvider'ga.
   */
  async issue(userId: string, dto: IssueDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("Foydalanuvchi topilmadi");

    let title = dto.title ?? "Oliy Matematika TV sertifikati";
    let score: number | null = null;
    if (dto.attemptId) {
      const attempt = await this.prisma.attempt.findUnique({
        where: { id: dto.attemptId },
        include: { test: { include: { translations: true } } },
      });
      if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
      if (attempt.status !== "completed") {
        throw new BadRequestException("Urinish yakunlanmagan");
      }
      // [TF-4] Mashq (practice/mistakes/review) urinishi sertifikatga asos bo'lolmaydi
      if (isPracticeKind(attempt.kind)) {
        throw new BadRequestException("Sertifikat faqat haqiqiy test urinishi uchun beriladi");
      }
      if (attempt.percentage < PASS_PERCENT) {
        throw new BadRequestException(
          `Sertifikat uchun kamida ${PASS_PERCENT}% talab qilinadi`,
        );
      }
      score = attempt.percentage;
      // Bitta urinishga bitta sertifikat.
      const dup = await this.prisma.certificate.findFirst({
        where: { attemptId: dto.attemptId, isDeleted: false },
      });
      if (dup) {
        return this.toDto(dup, user.fullName, score);
      }
      const testTitle =
        attempt.test?.translations.find((t) => t.lang === "uz")?.title ??
        attempt.test?.translations[0]?.title;
      if (testTitle) title = `${testTitle} — sertifikat`;
    }

    const code = await this.uniqueCode();
    // Avval yozuv (kod/id kerak).
    const cert = await this.prisma.certificate.create({
      data: {
        userId,
        attemptId: dto.attemptId ?? null,
        code,
        title,
      },
    });

    const pdf = await this.renderPdf({
      code,
      title,
      holder: user.fullName,
      issuedAt: cert.issuedAt,
    });
    const key = join("certificates", `${cert.id}.pdf`);
    await this.storage.put(key, pdf, "application/pdf");
    const updated = await this.prisma.certificate.update({
      where: { id: cert.id },
      data: { storageKey: key },
    });
    return this.toDto(updated, user.fullName, score);
  }

  /** Foydalanuvchining sertifikatlari — egasi ismi + ball (attempt.percentage) BILAN. */
  async mine(userId: string) {
    const rows = await this.prisma.certificate.findMany({
      where: { userId, isDeleted: false },
      orderBy: { issuedAt: "desc" },
      include: { user: { select: { fullName: true } } },
    });
    // Certificate.attempt — Prisma relation emas (faqat attemptId skalyar) — batch qidiramiz.
    const attemptIds = rows.map((c) => c.attemptId).filter((x): x is string => !!x);
    const attempts =
      attemptIds.length > 0
        ? await this.prisma.attempt.findMany({
            where: { id: { in: attemptIds } },
            select: { id: true, percentage: true },
          })
        : [];
    const scoreById = new Map(attempts.map((a) => [a.id, a.percentage]));
    return Promise.all(
      rows.map((c) =>
        this.toDto(c, c.user.fullName, c.attemptId ? (scoreById.get(c.attemptId) ?? null) : null),
      ),
    );
  }

  /** PDF faylini stream qiladi (egasi uchun — guard controllerда). */
  async streamPdf(
    userId: string,
    id: string,
    res: {
      setHeader(name: string, value: string): void;
      end(data?: Buffer): void;
    },
  ) {
    const cert = await this.prisma.certificate.findFirst({
      where: { id, isDeleted: false },
    });
    if (!cert || cert.userId !== userId) throw new ForbiddenException();
    if (!cert.storageKey) throw new NotFoundException("PDF topilmadi");
    const stream = await this.storage.getStream(cert.storageKey);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${cert.code}.pdf"`,
    );
    (stream as unknown as { pipe(dest: unknown): void }).pipe(res);
  }

  /**
   * PUBLIC — kod bo'yicha sertifikatni tekshiradi. Auth YO'Q.
   * Qaytadi: valid + egasi/sarlavha/sana (yoki valid=false).
   */
  async verify(code: string) {
    if (!isValidCodeFormat(code)) {
      return { valid: false, code };
    }
    const cert = await this.prisma.certificate.findFirst({
      where: { code, isDeleted: false },
      include: { user: { select: { fullName: true } } },
    });
    if (!cert) return { valid: false, code };
    const attempt = cert.attemptId
      ? await this.prisma.attempt.findUnique({ where: { id: cert.attemptId }, select: { percentage: true } })
      : null;
    return {
      valid: true,
      code: cert.code,
      title: cert.title,
      holder: cert.user.fullName,
      score: attempt?.percentage ?? null,
      issuedAt: cert.issuedAt,
      qrDataUrl: await this.qrDataUrl(cert.code),
    };
  }

  /**
   * PUBLIC — sertifikat QR'ini PNG sifatida beradi (Story'ga ulashish uchun
   * shareToStory HTTPS media URL talab qiladi). QR faqat public verify
   * sahifasiga ishora qiladi — sir yo'q. Yo'q/yaroqsiz kod → null (404).
   */
  async qrPng(code: string): Promise<Buffer | null> {
    if (!isValidCodeFormat(code)) return null;
    const cert = await this.prisma.certificate.findFirst({ where: { code, isDeleted: false } });
    if (!cert) return null;
    const base = process.env.PUBLIC_URL || process.env.WEBAPP_URL || "";
    try {
      return await qrToBuffer(verifyUrl(code, base), { margin: 2, width: 512 });
    } catch {
      return null;
    }
  }

  /** Real skanerlanadigan QR (verify URL'ini kodlaydi) — data:image/png;base64 URL sifatida. */
  private async qrDataUrl(code: string): Promise<string | null> {
    try {
      const base = process.env.PUBLIC_URL || process.env.WEBAPP_URL || "";
      return await qrToDataURL(verifyUrl(code, base), { margin: 1, width: 240 });
    } catch {
      return null;
    }
  }

  private async toDto(
    c: {
      id: string;
      code: string;
      title: string;
      issuedAt: Date;
      storageKey: string | null;
      attemptId: string | null;
    },
    holder: string,
    score: number | null,
  ) {
    return {
      id: c.id,
      code: c.code,
      title: c.title,
      holder,
      score,
      issuedAt: c.issuedAt,
      attemptId: c.attemptId,
      hasPdf: !!c.storageKey,
      pdfUrl: c.storageKey
        ? `/api/v1/certificates/${c.id}/pdf`
        : null,
      verifyPath: `/certificates/${c.code}/verify`,
      qrDataUrl: await this.qrDataUrl(c.code),
    };
  }

  /** pdfkit + qrcode bilan sertifikat PDF'ini render qiladi → Buffer. */
  private renderPdf(input: {
    code: string;
    title: string;
    holder: string;
    issuedAt: Date;
  }): Promise<Buffer> {
    const base = process.env.PUBLIC_URL || process.env.WEBAPP_URL || "";
    const url = verifyUrl(input.code, base);
    return new Promise<Buffer>((resolve, reject) => {
      try {
        const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 50 });
        const chunks: Buffer[] = [];
        doc.on("data", (c: Buffer) => chunks.push(c));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);

        const w = doc.page.width;
        // Ramka
        doc
          .lineWidth(3)
          .strokeColor("#2AABEE")
          .rect(30, 30, w - 60, doc.page.height - 60)
          .stroke();

        doc
          .fillColor("#0f172a")
          .fontSize(30)
          .text("SERTIFIKAT", 0, 90, { align: "center" });
        doc
          .fontSize(14)
          .fillColor("#64748b")
          .text("Oliy Matematika TV", { align: "center" });

        doc.moveDown(2);
        doc
          .fontSize(16)
          .fillColor("#334155")
          .text("Ushbu sertifikat", { align: "center" });
        doc
          .moveDown(0.5)
          .fontSize(26)
          .fillColor("#0f172a")
          .text(input.holder, { align: "center" });
        doc
          .moveDown(0.5)
          .fontSize(16)
          .fillColor("#334155")
          .text("nomiga berildi", { align: "center" });

        doc
          .moveDown(1.5)
          .fontSize(18)
          .fillColor("#2AABEE")
          .text(input.title, { align: "center" });

        doc
          .moveDown(2)
          .fontSize(12)
          .fillColor("#64748b")
          .text(
            `Berilgan sana: ${input.issuedAt.toISOString().slice(0, 10)}`,
            { align: "center" },
          );
        doc
          .fontSize(12)
          .fillColor("#64748b")
          .text(`Kod: ${input.code}`, { align: "center" });

        // QR kod (verify URL)
        qrToBuffer(url, { margin: 1, width: 120 })
          .then((qr) => {
            doc.image(qr, w - 180, doc.page.height - 200, { width: 120 });
            doc
              .fontSize(9)
              .fillColor("#94a3b8")
              .text("QR orqali tekshiring", w - 180, doc.page.height - 78, {
                width: 120,
                align: "center",
              });
            doc.end();
          })
          .catch((e) => {
            // QR bo'lmasa ham PDF chiqadi (verify URL matn sifatida).
            doc
              .fontSize(9)
              .fillColor("#94a3b8")
              .text(url, 50, doc.page.height - 78);
            doc.end();
            void e;
          });
      } catch (e) {
        reject(e as Error);
      }
    });
  }
}
