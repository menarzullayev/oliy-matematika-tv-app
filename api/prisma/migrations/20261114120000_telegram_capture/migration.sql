-- AlterTable
ALTER TABLE "users" ADD COLUMN "last_name" TEXT;
ALTER TABLE "users" ADD COLUMN "tg_language" TEXT;
ALTER TABLE "users" ADD COLUMN "first_start_param" TEXT;
ALTER TABLE "users" ADD COLUMN "last_start_param" TEXT;
ALTER TABLE "users" ADD COLUMN "first_start_at" DATETIME;
ALTER TABLE "users" ADD COLUMN "last_start_at" DATETIME;
ALTER TABLE "users" ADD COLUMN "start_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN "allows_write_pm" BOOLEAN;
ALTER TABLE "users" ADD COLUMN "photo_url" TEXT;
ALTER TABLE "users" ADD COLUMN "chat_type" TEXT;
ALTER TABLE "users" ADD COLUMN "chat_instance" TEXT;
ALTER TABLE "users" ADD COLUMN "last_seen_at" DATETIME;
ALTER TABLE "users" ADD COLUMN "bot_blocked_at" DATETIME;
