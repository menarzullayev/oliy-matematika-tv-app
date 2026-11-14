-- AlterTable: AI provider (subscription | api). Default: subscription (primary).
ALTER TABLE "ai_config" ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'subscription';
