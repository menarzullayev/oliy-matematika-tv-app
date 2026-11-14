-- [workstream F] feedback (thumbs / reaction), Opus re-check requests, referral binds and bonus attempts.
-- No foreign keys on purpose: these tables must survive and stay queryable independent of job/user cleanup.

-- CreateTable
CREATE TABLE "ai_feedback" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "job_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "rating" TEXT NOT NULL,
    "reason" TEXT,
    "source" TEXT NOT NULL DEFAULT 'button',
    "recheck_status" TEXT,
    "recheck_verdict" TEXT,
    "recheck_note" TEXT,
    "recheck_cost_usd" REAL NOT NULL DEFAULT 0,
    "recheck_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_feedback_job_id_user_id_key" ON "ai_feedback"("job_id", "user_id");

-- CreateIndex
CREATE INDEX "ai_feedback_created_at_idx" ON "ai_feedback"("created_at");

-- CreateIndex
CREATE INDEX "ai_feedback_recheck_status_idx" ON "ai_feedback"("recheck_status");

-- CreateTable
CREATE TABLE "ai_referrals" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "referrer_id" TEXT NOT NULL,
    "referee_id" TEXT NOT NULL,
    "referee_telegram_id" TEXT NOT NULL,
    "bound_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "granted_at" DATETIME
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_referrals_referee_id_key" ON "ai_referrals"("referee_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_referrals_referee_telegram_id_key" ON "ai_referrals"("referee_telegram_id");

-- CreateIndex
CREATE INDEX "ai_referrals_referrer_id_bound_at_idx" ON "ai_referrals"("referrer_id", "bound_at");

-- CreateTable
CREATE TABLE "ai_bonus_attempts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "referral_id" TEXT,
    "amount" INTEGER NOT NULL,
    "remaining" INTEGER NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_bonus_attempts_referral_id_source_key" ON "ai_bonus_attempts"("referral_id", "source");

-- CreateIndex
CREATE INDEX "ai_bonus_attempts_user_id_expires_at_idx" ON "ai_bonus_attempts"("user_id", "expires_at");
