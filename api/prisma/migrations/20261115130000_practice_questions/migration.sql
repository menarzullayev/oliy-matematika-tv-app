-- CreateTable
CREATE TABLE "practice_questions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "subject" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "lang" TEXT NOT NULL DEFAULT 'uz',
    "stem" TEXT NOT NULL,
    "options" TEXT NOT NULL,
    "correct_option_ids" TEXT NOT NULL,
    "explanation" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL,
    "source_ref" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "dedupe_key" TEXT NOT NULL,
    "served_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "practice_questions_dedupe_key_key" ON "practice_questions"("dedupe_key");

-- CreateIndex
CREATE INDEX "practice_questions_subject_topic_verified_idx" ON "practice_questions"("subject", "topic", "verified");
