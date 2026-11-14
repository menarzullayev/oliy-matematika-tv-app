-- [workstream P] Pro plan (Telegram Stars): subscriptions, payments, job priority.

-- AlterTable
ALTER TABLE "ai_jobs" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ai_subscriptions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "plan" TEXT NOT NULL DEFAULT 'pro',
    "status" TEXT NOT NULL DEFAULT 'active',
    "starts_at" DATETIME NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "is_recurring" BOOLEAN NOT NULL DEFAULT false,
    "charge_id" TEXT NOT NULL,
    "last_charge_id" TEXT,
    "stars_amount" INTEGER NOT NULL DEFAULT 0,
    "invoice_payload" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "ai_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ai_payments" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "subscription_id" TEXT,
    "charge_id" TEXT NOT NULL,
    "stars_amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "is_recurring" BOOLEAN NOT NULL DEFAULT false,
    "is_first_recurring" BOOLEAN NOT NULL DEFAULT false,
    "invoice_payload" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'paid',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "refunded_at" DATETIME,
    CONSTRAINT "ai_payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_subscriptions_charge_id_key" ON "ai_subscriptions"("charge_id");
CREATE INDEX "ai_subscriptions_user_id_status_expires_at_idx" ON "ai_subscriptions"("user_id", "status", "expires_at");
CREATE INDEX "ai_subscriptions_invoice_payload_idx" ON "ai_subscriptions"("invoice_payload");
CREATE UNIQUE INDEX "ai_payments_charge_id_key" ON "ai_payments"("charge_id");
CREATE INDEX "ai_payments_user_id_created_at_idx" ON "ai_payments"("user_id", "created_at");
CREATE INDEX "ai_jobs_status_priority_created_at_idx" ON "ai_jobs"("status", "priority", "created_at");
