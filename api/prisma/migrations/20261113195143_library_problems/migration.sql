-- CreateTable
CREATE TABLE "library_problems" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "topic" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "steps" TEXT NOT NULL,
    "final_answer" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "suggested_by" TEXT,
    "reviewed_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "library_problems_dedupe_key_key" ON "library_problems"("dedupe_key");

-- CreateIndex
CREATE INDEX "library_problems_status_topic_idx" ON "library_problems"("status", "topic");
