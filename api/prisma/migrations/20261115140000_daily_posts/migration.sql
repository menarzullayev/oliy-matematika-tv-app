-- CreateTable
CREATE TABLE "daily_posts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT 'matematika',
    "topic" TEXT NOT NULL DEFAULT '',
    "statement" TEXT NOT NULL DEFAULT '',
    "post_text" TEXT NOT NULL DEFAULT '',
    "solution" TEXT NOT NULL DEFAULT '',
    "channel_message_id" INTEGER,
    "reveal_message_id" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'generating',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" REAL NOT NULL DEFAULT 0,
    "error" TEXT,
    "posted_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "daily_posts_date_key" ON "daily_posts"("date");
