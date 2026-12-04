-- Data «Связанные файлы»: безопасный возврат архива (restore v2). Аддитивно: три новые таблицы, существующие не меняются.
-- Идемпотентно: CREATE TABLE/INDEX IF NOT EXISTS.
-- Откат (не нужен для отката кода — старый код таблиц не читает): DROP TABLE "DataRestoreAction"; DROP TABLE "DataRestoreRun"; DROP TABLE "DataFileVersion";

CREATE TABLE IF NOT EXISTS "DataRestoreRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL DEFAULT '',
    "rootRel" TEXT NOT NULL,
    "archiveName" TEXT NOT NULL DEFAULT '',
    "archiveSha256" TEXT NOT NULL DEFAULT '',
    "archiveSize" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'preview',
    "missingBefore" INTEGER,
    "missingAfter" INTEGER,
    "newMissing" TEXT NOT NULL DEFAULT '',
    "error" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" DATETIME
);
CREATE INDEX IF NOT EXISTS "DataRestoreRun_rootRel_createdAt_idx" ON "DataRestoreRun"("rootRel", "createdAt");
CREATE INDEX IF NOT EXISTS "DataRestoreRun_createdAt_idx" ON "DataRestoreRun"("createdAt");

CREATE TABLE IF NOT EXISTS "DataRestoreAction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "archRel" TEXT NOT NULL,
    "targetRel" TEXT NOT NULL DEFAULT '',
    "action" TEXT NOT NULL,
    "matchBy" TEXT NOT NULL DEFAULT 'path',
    "oldSha256" TEXT NOT NULL DEFAULT '',
    "newSha256" TEXT NOT NULL DEFAULT '',
    "versionId" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "applied" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "DataRestoreAction_runId_fkey" FOREIGN KEY ("runId") REFERENCES "DataRestoreRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "DataRestoreAction_runId_idx" ON "DataRestoreAction"("runId");

CREATE TABLE IF NOT EXISTS "DataFileVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rel" TEXT NOT NULL,
    "sha256" TEXT NOT NULL DEFAULT '',
    "size" INTEGER NOT NULL DEFAULT 0,
    "storedRel" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT 'restore',
    "runId" TEXT NOT NULL DEFAULT '',
    "userId" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "restoredAt" DATETIME
);
CREATE INDEX IF NOT EXISTS "DataFileVersion_rel_createdAt_idx" ON "DataFileVersion"("rel", "createdAt");
CREATE INDEX IF NOT EXISTS "DataFileVersion_runId_idx" ON "DataFileVersion"("runId");
