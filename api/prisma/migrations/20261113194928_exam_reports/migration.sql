-- CreateTable
CREATE TABLE "exam_reports" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "exam_name" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reviewed_by" TEXT,
    "review_note" TEXT,
    "reviewed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "exam_reports_status_created_at_idx" ON "exam_reports"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "exam_reports_user_id_dedupe_key_key" ON "exam_reports"("user_id", "dedupe_key");
