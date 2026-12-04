-- План на месяц по проекту. Аддитивно: три новые таблицы, существующие PipeDay* не меняются.
-- Идемпотентно: CREATE TABLE/INDEX IF NOT EXISTS (на 51 таблицы уже могут быть).
-- Применять после 20261111170000_dayplan_only.
-- Откат: DROP TABLE "PipeMonthAlloc"; DROP TABLE "PipeMonthShare"; DROP TABLE "PipeMonthPlan";

-- CreateTable
CREATE TABLE IF NOT EXISTS "PipeMonthPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "totalMinutes" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PipeMonthPlan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "PipeDayProject" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PipeMonthPlan_projectId_month_key" ON "PipeMonthPlan"("projectId", "month");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PipeMonthPlan_month_idx" ON "PipeMonthPlan"("month");

-- CreateTable
CREATE TABLE IF NOT EXISTS "PipeMonthShare" (
    "planId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL,
    PRIMARY KEY ("planId", "userId"),
    CONSTRAINT "PipeMonthShare_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PipeMonthPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PipeMonthShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PipeMonthShare_userId_idx" ON "PipeMonthShare"("userId");

-- CreateTable
CREATE TABLE IF NOT EXISTS "PipeMonthAlloc" (
    "planId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ymd" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    PRIMARY KEY ("planId", "userId", "ymd"),
    CONSTRAINT "PipeMonthAlloc_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PipeMonthPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PipeMonthAlloc_userId_ymd_idx" ON "PipeMonthAlloc"("userId", "ymd");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PipeMonthAlloc_ymd_idx" ON "PipeMonthAlloc"("ymd");
