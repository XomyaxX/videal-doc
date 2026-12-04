-- План отдела пайплайна по ролям (Максарг). Аддитивно: новые таблицы, существующие не меняются.
-- Откат: 20261202180000_pipe_roles.rollback.sql (DROP TABLE новых таблиц).

CREATE TABLE "PipeRoleNorm" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "dept" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "period" TEXT NOT NULL,
    "effectiveFrom" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PipeRoleNorm_dept_role_effectiveFrom_idx" ON "PipeRoleNorm"("dept", "role", "effectiveFrom");

CREATE TABLE "PipeRoleAssign" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "dept" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "userId" TEXT,
    "startsOn" TEXT NOT NULL,
    "endsOn" TEXT,
    "stubKey" TEXT NOT NULL DEFAULT "",
    "stubName" TEXT NOT NULL DEFAULT "",
    "note" TEXT NOT NULL DEFAULT "",
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PipeRoleAssign_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "PipeRoleAssign_dept_role_idx" ON "PipeRoleAssign"("dept", "role");
CREATE INDEX "PipeRoleAssign_userId_idx" ON "PipeRoleAssign"("userId");

CREATE TABLE "PipeRoleLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "dept" TEXT NOT NULL,
    "directorAssignId" TEXT NOT NULL,
    "promptAssignId" TEXT NOT NULL,
    "startsOn" TEXT NOT NULL,
    "endsOn" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PipeRoleLink_directorAssignId_fkey" FOREIGN KEY ("directorAssignId") REFERENCES "PipeRoleAssign" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PipeRoleLink_promptAssignId_fkey" FOREIGN KEY ("promptAssignId") REFERENCES "PipeRoleAssign" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PipeRoleLink_dept_directorAssignId_idx" ON "PipeRoleLink"("dept", "directorAssignId");

CREATE TABLE "PipeRoleSettings" (
    "dept" TEXT NOT NULL PRIMARY KEY,
    "directorMode" TEXT NOT NULL DEFAULT "shared",
    "updatedById" TEXT NOT NULL DEFAULT "",
    "updatedAt" DATETIME NOT NULL
);

CREATE TABLE "PipeRoleFact" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "dept" TEXT NOT NULL,
    "assignId" TEXT NOT NULL,
    "userId" TEXT,
    "role" TEXT NOT NULL,
    "ymd" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT "submitted",
    "comment" TEXT NOT NULL DEFAULT "",
    "submittedById" TEXT NOT NULL,
    "submittedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedById" TEXT,
    "confirmedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PipeRoleFact_assignId_fkey" FOREIGN KEY ("assignId") REFERENCES "PipeRoleAssign" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PipeRoleFact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PipeRoleFact_assignId_ymd_key" ON "PipeRoleFact"("assignId", "ymd");
CREATE INDEX "PipeRoleFact_dept_role_ymd_idx" ON "PipeRoleFact"("dept", "role", "ymd");
CREATE INDEX "PipeRoleFact_userId_ymd_idx" ON "PipeRoleFact"("userId", "ymd");

CREATE TABLE "PipeMonthLock" (
    "dept" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "lockedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedById" TEXT NOT NULL,
    "unlockedAt" DATETIME,
    "unlockedById" TEXT,
    "snapshotJson" TEXT NOT NULL DEFAULT "{}",
    PRIMARY KEY ("dept", "month")
);
