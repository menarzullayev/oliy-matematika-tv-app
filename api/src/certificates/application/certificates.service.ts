import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { join } from "path";
import { isPracticeKind } from "../../common/kinds";
import { generateCode, isValidCodeFormat } from "../domain/code";
import {
  CERTIFICATE_FILES,
  CERTIFICATE_PDF,
  CERTIFICATES_REPOSITORY,
  type CertificateFiles,
  type CertificatePdf,
  type CertificatesRepository,
} from "./certificates.repository";

interface IssueDto {
  attemptId?: string;
  title?: string;
}

/** Sertifikat berish uchun minimal o'tish foizi. */
const PASS_PERCENT = Number(process.env.CERT_PASS_PERCENT ?? 60);

function verifyBase(): string {
  return process.env.PUBLIC_URL || process.env.WEBAPP_URL || "";
}

@Injectable()
export class CertificatesService {
  constructor(
    @Inject(CERTIFICATES_REPOSITORY) private readonly repo: CertificatesRepository,
    @Inject(CERTIFICATE_PDF) private readonly pdf: CertificatePdf,
    @Inject(CERTIFICATE_FILES) private readonly files: CertificateFiles,
  ) {}

  /** Takrorlanmas kod yasaydi (DB tekshiruvi bilan, bir necha urinish). */
  private async uniqueCode(): Promise<string> {
    for (let i = 0; i < 10; i++) {
      const code = generateCode();
      if (!(await this.repo.codeExists(code))) return code;
    }
    throw new BadRequestException("Kod yaratib bo'lmadi (urinishlar tugadi)");
  }

  /**
   * Joriy foydalanuvchi uchun sertifikat beradi. `attemptId` berilsa — o'sha
   * urinish o'tgan (PASS_PERCENT) bo'lishi shart. PDF (QR bilan) StorageProvider'ga.
   */
  async issue(userId: string, dto: IssueDto) {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundException("Foydalanuvchi topilmadi");

    let title = dto.title ?? "Oliy Matematika TV sertifikati";
    let score: number | null = null;
    if (dto.attemptId) {
      const attempt = await this.repo.findAttemptForIssue(dto.attemptId);
      if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
      if (attempt.status !== "completed") {
        throw new BadRequestException("Urinish yakunlanmagan");
      }
      // [TF-4] Mashq (practice/mistakes/review) urinishi sertifikatga asos bo'lolmaydi
      if (isPracticeKind(attempt.kind)) {
        throw new BadRequestException("Sertifikat faqat haqiqiy test urinishi uchun beriladi");
      }
      if (attempt.percentage < PASS_PERCENT) {
        throw new BadRequestException(`Sertifikat uchun kamida ${PASS_PERCENT}% talab qilinadi`);
      }
      score = attempt.percentage;
      // Bitta urinishga bitta sertifikat.
      // R3: find-then-create is not atomic and there is no DB unique on attemptId; kept as is.
      const dup = await this.repo.findActiveByAttempt(dto.attemptId);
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
    // R4: the row is written before the PDF; a failed put leaves a row without storageKey; kept as is.
    const cert = await this.repo.create({
      userId,
      attemptId: dto.attemptId ?? null,
      code,
      title,
    });

    const pdf = await this.pdf.render(
      { code, title, holder: user.fullName, issuedAt: cert.issuedAt },
      verifyBase(),
    );
    const key = join("certificates", `${cert.id}.pdf`);
    await this.files.put(key, pdf, "application/pdf");
    const updated = await this.repo.setStorageKey(cert.id, key);
    return this.toDto(updated, user.fullName, score);
  }

  /** Foydalanuvchining sertifikatlari — egasi ismi + ball (attempt.percentage) BILAN. */
  async mine(userId: string) {
    const rows = await this.repo.listMineWithHolder(userId);
    // Certificate.attempt — Prisma relation emas (faqat attemptId skalyar) — batch qidiramiz.
    const attemptIds = rows.map((c) => c.attemptId).filter((x): x is string => !!x);
    const attempts = attemptIds.length > 0 ? await this.repo.findScoresByIds(attemptIds) : [];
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
    const cert = await this.repo.findActiveById(id);
    if (!cert || cert.userId !== userId) throw new ForbiddenException();
    if (!cert.storageKey) throw new NotFoundException("PDF topilmadi");
    const stream = await this.files.getStream(cert.storageKey);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${cert.code}.pdf"`);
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
    const cert = await this.repo.findActiveByCodeWithHolder(code);
    if (!cert) return { valid: false, code };
    const attempt = cert.attemptId ? await this.repo.findAttemptPercentage(cert.attemptId) : null;
    return {
      valid: true,
      code: cert.code,
      title: cert.title,
      holder: cert.user.fullName,
      score: attempt?.percentage ?? null,
      issuedAt: cert.issuedAt,
      qrDataUrl: await this.pdf.qrDataUrl(cert.code, verifyBase()),
    };
  }

  /**
   * PUBLIC — sertifikat QR'ini PNG sifatida beradi (Story'ga ulashish uchun
   * shareToStory HTTPS media URL talab qiladi). QR faqat public verify
   * sahifasiga ishora qiladi — sir yo'q. Yo'q/yaroqsiz kod → null (404).
   */
  async qrPng(code: string): Promise<Buffer | null> {
    if (!isValidCodeFormat(code)) return null;
    const cert = await this.repo.findActiveByCode(code);
    if (!cert) return null;
    return this.pdf.qrPng(code, verifyBase());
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
      pdfUrl: c.storageKey ? `/api/v1/certificates/${c.id}/pdf` : null,
      verifyPath: `/certificates/${c.code}/verify`,
      qrDataUrl: await this.pdf.qrDataUrl(c.code, verifyBase()),
    };
  }
}
