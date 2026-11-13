-- CreateTable
CREATE TABLE "pricing_plans" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "amount" INTEGER NOT NULL DEFAULT 0,
    "duration_days" INTEGER,
    "tier" TEXT NOT NULL DEFAULT 'standart',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "starts_at" DATETIME,
    "ends_at" DATETIME,
    "max_per_user" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "pricing_promos" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "percent_off" INTEGER,
    "amount_off" INTEGER,
    "plan_code" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "expires_at" DATETIME,
    "max_uses" INTEGER,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "pricing_plans_code_key" ON "pricing_plans"("code");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_promos_code_key" ON "pricing_promos"("code");
