import { Injectable } from "@nestjs/common";
import PDFDocument from "pdfkit";
import { toBuffer as qrToBuffer, toDataURL as qrToDataURL } from "qrcode";
import { verifyUrl } from "../domain/code";
import type { CertificatePdf } from "../application/certificates.repository";

/** pdfkit + qrcode renderer of the certificate port. Moved from the service unchanged. */
@Injectable()
export class PdfCertificateRenderer implements CertificatePdf {
  /** pdfkit + qrcode bilan sertifikat PDF'ini render qiladi → Buffer. */
  render(
    input: { code: string; title: string; holder: string; issuedAt: Date },
    verifyBase: string,
  ): Promise<Buffer> {
    const url = verifyUrl(input.code, verifyBase);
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

        doc.fillColor("#0f172a").fontSize(30).text("SERTIFIKAT", 0, 90, { align: "center" });
        doc.fontSize(14).fillColor("#64748b").text("Oliy Matematika TV", { align: "center" });

        doc.moveDown(2);
        doc.fontSize(16).fillColor("#334155").text("Ushbu sertifikat", { align: "center" });
        doc.moveDown(0.5).fontSize(26).fillColor("#0f172a").text(input.holder, { align: "center" });
        doc
          .moveDown(0.5)
          .fontSize(16)
          .fillColor("#334155")
          .text("nomiga berildi", { align: "center" });

        doc.moveDown(1.5).fontSize(18).fillColor("#2AABEE").text(input.title, { align: "center" });

        doc
          .moveDown(2)
          .fontSize(12)
          .fillColor("#64748b")
          .text(`Berilgan sana: ${input.issuedAt.toISOString().slice(0, 10)}`, { align: "center" });
        doc.fontSize(12).fillColor("#64748b").text(`Kod: ${input.code}`, { align: "center" });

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
          .catch(() => {
            // QR bo'lmasa ham PDF chiqadi (verify URL matn sifatida).
            doc
              .fontSize(9)
              .fillColor("#94a3b8")
              .text(url, 50, doc.page.height - 78);
            doc.end();
          });
      } catch (e) {
        reject(e);
      }
    });
  }

  async qrDataUrl(code: string, verifyBase: string): Promise<string | null> {
    try {
      return await qrToDataURL(verifyUrl(code, verifyBase), { margin: 1, width: 240 });
    } catch {
      return null;
    }
  }

  async qrPng(code: string, verifyBase: string): Promise<Buffer | null> {
    try {
      return await qrToBuffer(verifyUrl(code, verifyBase), { margin: 2, width: 512 });
    } catch {
      return null;
    }
  }
}
