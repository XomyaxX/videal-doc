-- План дня пайплайна (план/факт в минутах). Аддитивно: только 6 новых таблиц и индексы,
-- существующие таблицы не меняются. Применять после 20261109120000_inventory_rounds.
-- Откат: DROP TABLE шести PipeDay*-таблиц (данные плана дня пропадут, остальное не задето).

-- CreateTable
CREATE TABLE "PipeDayProject" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "dept" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" DATETIME,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PipeDayMember" (
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("projectId", "userId"),
    CONSTRAINT "PipeDayMember_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "PipeDayProject" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PipeDayMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PipeDayEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ymd" TEXT NOT NULL,
    "planMin" INTEGER NOT NULL DEFAULT 0,
    "factMin" INTEGER,
    "comment" TEXT NOT NULL DEFAULT '',
    "planById" TEXT,
    "planAt" DATETIME,
    "factById" TEXT,
    "factAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PipeDayEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "PipeDayProject" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PipeDayEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PipeDayClose" (
    "dept" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ymd" TEXT NOT NULL,
    "closedById" TEXT NOT NULL,
    "closedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("dept", "userId", "ymd"),
    CONSTRAINT "PipeDayClose_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PipeDaySettings" (
    "dept" TEXT NOT NULL PRIMARY KEY,
    "dayEndMin" INTEGER NOT NULL DEFAULT 1080,
    "updatedById" TEXT NOT NULL DEFAULT '',
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PipeDayPlanner" (
    "dept" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("dept", "userId"),
    CONSTRAINT "PipeDayPlanner_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PipeDayProject_dept_archivedAt_idx" ON "PipeDayProject"("dept", "archivedAt");

-- CreateIndex
CREATE INDEX "PipeDayMember_userId_idx" ON "PipeDayMember"("userId");

-- CreateIndex
CREATE INDEX "PipeDayEntry_ymd_idx" ON "PipeDayEntry"("ymd");

-- CreateIndex
CREATE INDEX "PipeDayEntry_userId_ymd_idx" ON "PipeDayEntry"("userId", "ymd");

-- CreateIndex
CREATE UNIQUE INDEX "PipeDayEntry_projectId_userId_ymd_key" ON "PipeDayEntry"("projectId", "userId", "ymd");

-- CreateIndex
CREATE INDEX "PipeDayClose_dept_ymd_idx" ON "PipeDayClose"("dept", "ymd");

-- CreateIndex
CREATE INDEX "PipeDayPlanner_userId_idx" ON "PipeDayPlanner"("userId");

