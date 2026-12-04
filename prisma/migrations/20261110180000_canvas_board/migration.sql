-- Аддитивная миграция раздела «Холст» (этап 1 «Мудборд»).
-- Только CREATE TABLE / CREATE INDEX для Canvas*. Существующие таблицы и данные не меняются.
-- Накатывать на офисную базу только по videal-doc-deploy и после дословного «да» владельца.

-- CreateTable
CREATE TABLE "CanvasFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'board',
    "engine" TEXT NOT NULL DEFAULT 'excalidraw',
    "ownerId" TEXT,
    "updatedById" TEXT,
    "departmentId" TEXT,
    "workBoardTaskId" TEXT,
    "prodTaskId" TEXT,
    "docPath" TEXT NOT NULL DEFAULT '',
    "docSize" INTEGER NOT NULL DEFAULT 0,
    "elementCount" INTEGER NOT NULL DEFAULT 0,
    "thumbFileId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "linkAccess" TEXT NOT NULL DEFAULT 'none',
    "lastSnapshotAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    CONSTRAINT "CanvasFile_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CanvasFile_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CanvasFile_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CanvasFile_workBoardTaskId_fkey" FOREIGN KEY ("workBoardTaskId") REFERENCES "WorkBoardTask" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CanvasFile_prodTaskId_fkey" FOREIGN KEY ("prodTaskId") REFERENCES "Task" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CanvasMember" (
    "fileId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("fileId", "userId"),
    CONSTRAINT "CanvasMember_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "CanvasFile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CanvasMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CanvasAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fileId" TEXT NOT NULL,
    "assetKey" TEXT NOT NULL,
    "storedFileId" TEXT NOT NULL,
    "previewStoredFileId" TEXT,
    "sha256" TEXT NOT NULL DEFAULT '',
    "mime" TEXT NOT NULL DEFAULT '',
    "width" INTEGER NOT NULL DEFAULT 0,
    "height" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CanvasAsset_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "CanvasFile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CanvasVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fileId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "label" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'auto',
    "docPath" TEXT NOT NULL,
    "docSize" INTEGER NOT NULL DEFAULT 0,
    "authorId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CanvasVersion_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "CanvasFile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CanvasVersion_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CanvasComment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fileId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "nodeId" TEXT,
    "x" REAL NOT NULL DEFAULT 0,
    "y" REAL NOT NULL DEFAULT 0,
    "body" TEXT NOT NULL,
    "authorId" TEXT,
    "resolvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" DATETIME,
    CONSTRAINT "CanvasComment_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "CanvasFile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CanvasComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CanvasFile_deletedAt_updatedAt_idx" ON "CanvasFile"("deletedAt", "updatedAt");

-- CreateIndex
CREATE INDEX "CanvasFile_departmentId_idx" ON "CanvasFile"("departmentId");

-- CreateIndex
CREATE INDEX "CanvasFile_workBoardTaskId_idx" ON "CanvasFile"("workBoardTaskId");

-- CreateIndex
CREATE INDEX "CanvasFile_prodTaskId_idx" ON "CanvasFile"("prodTaskId");

-- CreateIndex
CREATE INDEX "CanvasMember_userId_idx" ON "CanvasMember"("userId");

-- CreateIndex
CREATE INDEX "CanvasAsset_sha256_idx" ON "CanvasAsset"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "CanvasAsset_fileId_assetKey_key" ON "CanvasAsset"("fileId", "assetKey");

-- CreateIndex
CREATE INDEX "CanvasVersion_fileId_createdAt_idx" ON "CanvasVersion"("fileId", "createdAt");

-- CreateIndex
CREATE INDEX "CanvasComment_fileId_nodeId_idx" ON "CanvasComment"("fileId", "nodeId");

-- CreateIndex
CREATE INDEX "CanvasComment_threadId_idx" ON "CanvasComment"("threadId");

