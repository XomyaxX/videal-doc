-- График отпусков. Аддитивно, идемпотентно. Чужие таблицы не меняются.
-- На проде, если нет _prisma_migrations:
--   sqlite3 /srv/videal-edo/data/videal.db < prisma/manual/20261207120000_vacation_schedule.sql
-- Откат: prisma/manual/20261207120000_vacation_schedule.rollback.sql

CREATE TABLE IF NOT EXISTS "VacationSchedule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "concurrencyMode" TEXT NOT NULL DEFAULT 'simultaneous',
    "concurrencyLimit" INTEGER NOT NULL DEFAULT 2,
    "approvalDeadline" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "approvedAt" DATETIME,
    "approvedById" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VacationSchedule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "VacationSchedule_year_idx" ON "VacationSchedule"("year");

CREATE TABLE IF NOT EXISTS "VacationMember" (
    "scheduleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "VacationMember_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "VacationSchedule" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VacationMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    PRIMARY KEY ("scheduleId", "userId")
);
CREATE INDEX IF NOT EXISTS "VacationMember_userId_idx" ON "VacationMember"("userId");

CREATE TABLE IF NOT EXISTS "VacationPeriod" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scheduleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startYmd" TEXT NOT NULL,
    "endYmd" TEXT NOT NULL,
    "agreedEarly" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VacationPeriod_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "VacationSchedule" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VacationPeriod_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "VacationPeriod_scheduleId_userId_idx" ON "VacationPeriod"("scheduleId", "userId");
CREATE INDEX IF NOT EXISTS "VacationPeriod_userId_idx" ON "VacationPeriod"("userId");

CREATE TABLE IF NOT EXISTS "VacationBlackout" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scheduleId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "startYmd" TEXT NOT NULL,
    "endYmd" TEXT NOT NULL,
    CONSTRAINT "VacationBlackout_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "VacationSchedule" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "VacationBlackout_scheduleId_idx" ON "VacationBlackout"("scheduleId");

CREATE TABLE IF NOT EXISTS "VacationChange" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scheduleId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL DEFAULT '',
    "action" TEXT NOT NULL,
    "beforeJson" TEXT NOT NULL DEFAULT '',
    "afterJson" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VacationChange_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "VacationSchedule" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VacationChange_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "VacationChange_scheduleId_createdAt_idx" ON "VacationChange"("scheduleId", "createdAt");
