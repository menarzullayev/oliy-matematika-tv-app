import type { Readable } from "stream";

/**
 * Port of the certificates feature. The Prisma adapter is bound in certificates.module.ts.
 * Two more tokens sit in this file: the PDF/QR renderer and the file store (both infrastructure adapters, not repositories).
 */
export const CERTIFICATES_REPOSITORY = Symbol("CERTIFICATES_REPOSITORY");
export const CERTIFICATE_PDF = Symbol("CERTIFICATE_PDF");
export const CERTIFICATE_FILES = Symbol("CERTIFICATE_FILES");

export interface CertificateRow {
  id: string;
  userId: string;
  attemptId: string | null;
  code: string;
  title: string;
  storageKey: string | null;
  issuedAt: Date;
  isDeleted: boolean;
}

export interface CertificateAttemptRow {
  id: string;
  userId: string;
  status: string;
  kind: string;
  percentage: number;
  test: { translations: { lang: string; title: string }[] } | null;
}

export interface CertificatesRepository {
  /** certificate.findUnique by code (the uniqueCode loop). */
  codeExists(code: string): Promise<boolean>;
  /** Active certificate of one attempt (isDeleted false). */
  findActiveByAttempt(attemptId: string): Promise<CertificateRow | null>;
  create(input: {
    userId: string;
    attemptId: string | null;
    code: string;
    title: string;
  }): Promise<CertificateRow>;
  setStorageKey(id: string, storageKey: string): Promise<CertificateRow>;
  /** The user's active certificates, newest first, with the holder name. */
  listMineWithHolder(userId: string): Promise<(CertificateRow & { user: { fullName: string } })[]>;
  findActiveById(id: string): Promise<CertificateRow | null>;
  findActiveByCodeWithHolder(
    code: string,
  ): Promise<(CertificateRow & { user: { fullName: string } }) | null>;
  findActiveByCode(code: string): Promise<CertificateRow | null>;
  findUserById(userId: string): Promise<{ id: string; fullName: string } | null>;
  /** Attempt with its test translations (the issue rules). */
  findAttemptForIssue(attemptId: string): Promise<CertificateAttemptRow | null>;
  findScoresByIds(ids: string[]): Promise<{ id: string; percentage: number }[]>;
  findAttemptPercentage(attemptId: string): Promise<{ percentage: number } | null>;
}

export interface CertificatePdf {
  render(
    input: { code: string; title: string; holder: string; issuedAt: Date },
    verifyBase: string,
  ): Promise<Buffer>;
  /** data: URL of the verify QR, or null when it cannot be made. */
  qrDataUrl(code: string, verifyBase: string): Promise<string | null>;
  /** PNG of the verify QR, or null when it cannot be made. */
  qrPng(code: string, verifyBase: string): Promise<Buffer | null>;
}

export interface CertificateFiles {
  put(key: string, buffer: Buffer, mime: string): Promise<void>;
  getStream(key: string): Promise<Readable>;
}
