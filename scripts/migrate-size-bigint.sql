-- Видеал.Док: объявленный тип колонок size/docSize/archiveSize INTEGER → BIGINT.
-- Хранение SQLite и так INTEGER 64-бит, но Prisma 6 при declared INTEGER
-- падает с P2023 на значениях > 2^31−1. Library* уже BIGINT.
-- Прод без таблицы _prisma_migrations: этот SQL применяется пакетом после бэкапа БД,
-- только если StoredFile.size ещё INTEGER (идемпотентно).
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_StoredFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" BIGINT NOT NULL,
    "path" TEXT NOT NULL,
    "sha256" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_StoredFile" ("createdAt", "createdById", "id", "mimeType", "originalName", "path", "sha256", "size") SELECT "createdAt", "createdById", "id", "mimeType", "originalName", "path", "sha256", "size" FROM "StoredFile";
DROP TABLE "StoredFile";
ALTER TABLE "new_StoredFile" RENAME TO "StoredFile";
CREATE TABLE "new_JobMessageFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "messageId" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL DEFAULT '',
    "size" BIGINT NOT NULL DEFAULT 0,
    "fileId" TEXT NOT NULL DEFAULT '',
    "absPath" TEXT NOT NULL DEFAULT '',
    "uncPath" TEXT NOT NULL DEFAULT '',
    "uploadedById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JobMessageFile_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "JobMessage" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "JobMessageFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_JobMessageFile" ("absPath", "createdAt", "fileId", "id", "messageId", "mimeType", "originalName", "size", "uncPath", "uploadedById") SELECT "absPath", "createdAt", "fileId", "id", "messageId", "mimeType", "originalName", "size", "uncPath", "uploadedById" FROM "JobMessageFile";
DROP TABLE "JobMessageFile";
ALTER TABLE "new_JobMessageFile" RENAME TO "JobMessageFile";
CREATE TABLE "new_ProdChatFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "messageId" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL DEFAULT '',
    "size" BIGINT NOT NULL DEFAULT 0,
    "fileId" TEXT NOT NULL DEFAULT '',
    "previewFileId" TEXT NOT NULL DEFAULT '',
    "absPath" TEXT NOT NULL DEFAULT '',
    "uncPath" TEXT NOT NULL DEFAULT '',
    "uploadedById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProdChatFile_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ProdChatMessage" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProdChatFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_ProdChatFile" ("absPath", "createdAt", "fileId", "id", "messageId", "mimeType", "originalName", "previewFileId", "size", "uncPath", "uploadedById") SELECT "absPath", "createdAt", "fileId", "id", "messageId", "mimeType", "originalName", "previewFileId", "size", "uncPath", "uploadedById" FROM "ProdChatFile";
DROP TABLE "ProdChatFile";
ALTER TABLE "new_ProdChatFile" RENAME TO "ProdChatFile";
CREATE TABLE "new_TaskFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "taskId" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" BIGINT NOT NULL,
    "absPath" TEXT NOT NULL,
    "uncPath" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'playblast',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "uploadedById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TaskFile_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TaskFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_TaskFile" ("absPath", "createdAt", "id", "kind", "mimeType", "originalName", "size", "sortOrder", "taskId", "uncPath", "uploadedById") SELECT "absPath", "createdAt", "id", "kind", "mimeType", "originalName", "size", "sortOrder", "taskId", "uncPath", "uploadedById" FROM "TaskFile";
DROP TABLE "TaskFile";
ALTER TABLE "new_TaskFile" RENAME TO "TaskFile";
CREATE TABLE "new_ChatMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "chatId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'text',
    "keyGen" INTEGER NOT NULL DEFAULT 0,
    "ciphertext" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "replyToId" TEXT NOT NULL DEFAULT '',
    "size" BIGINT NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" DATETIME,
    "deletedAt" DATETIME,
    CONSTRAINT "ChatMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "Chat" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChatMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_ChatMessage" ("authorId", "chatId", "ciphertext", "createdAt", "deletedAt", "editedAt", "id", "iv", "keyGen", "replyToId", "size", "type") SELECT "authorId", "chatId", "ciphertext", "createdAt", "deletedAt", "editedAt", "id", "iv", "keyGen", "replyToId", "size", "type" FROM "ChatMessage";
DROP TABLE "ChatMessage";
ALTER TABLE "new_ChatMessage" RENAME TO "ChatMessage";
CREATE INDEX "ChatMessage_chatId_createdAt_idx" ON "ChatMessage"("chatId", "createdAt");
CREATE TABLE "new_ChatBlob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "chatId" TEXT NOT NULL,
    "messageId" TEXT,
    "size" BIGINT NOT NULL,
    "path" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "mime" TEXT NOT NULL DEFAULT '',
    "originalName" TEXT NOT NULL DEFAULT '',
    "previewId" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatBlob_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "Chat" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChatBlob_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ChatBlob" ("chatId", "createdAt", "createdById", "id", "iv", "messageId", "mime", "originalName", "path", "previewId", "size") SELECT "chatId", "createdAt", "createdById", "id", "iv", "messageId", "mime", "originalName", "path", "previewId", "size" FROM "ChatBlob";
DROP TABLE "ChatBlob";
ALTER TABLE "new_ChatBlob" RENAME TO "ChatBlob";
CREATE INDEX "ChatBlob_chatId_idx" ON "ChatBlob"("chatId");
CREATE TABLE "new_CanvasFile" (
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
    "docSize" BIGINT NOT NULL DEFAULT 0,
    "elementCount" INTEGER NOT NULL DEFAULT 0,
    "thumbFileId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "linkAccess" TEXT NOT NULL DEFAULT 'none',
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "departmentRole" TEXT NOT NULL DEFAULT 'viewer',
    "responsibleId" TEXT,
    "lastSnapshotAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    CONSTRAINT "CanvasFile_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CanvasFile_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CanvasFile_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CanvasFile_workBoardTaskId_fkey" FOREIGN KEY ("workBoardTaskId") REFERENCES "WorkBoardTask" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CanvasFile_prodTaskId_fkey" FOREIGN KEY ("prodTaskId") REFERENCES "Task" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "CanvasFile_responsibleId_fkey" FOREIGN KEY ("responsibleId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_CanvasFile" ("createdAt", "deletedAt", "departmentId", "departmentRole", "docPath", "docSize", "elementCount", "engine", "id", "kind", "lastSnapshotAt", "linkAccess", "ownerId", "prodTaskId", "projectId", "responsibleId", "thumbFileId", "title", "updatedAt", "updatedById", "version", "visibility", "workBoardTaskId") SELECT "createdAt", "deletedAt", "departmentId", "departmentRole", "docPath", "docSize", "elementCount", "engine", "id", "kind", "lastSnapshotAt", "linkAccess", "ownerId", "prodTaskId", "projectId", "responsibleId", "thumbFileId", "title", "updatedAt", "updatedById", "version", "visibility", "workBoardTaskId" FROM "CanvasFile";
DROP TABLE "CanvasFile";
ALTER TABLE "new_CanvasFile" RENAME TO "CanvasFile";
CREATE INDEX "CanvasFile_deletedAt_updatedAt_idx" ON "CanvasFile"("deletedAt", "updatedAt");
CREATE INDEX "CanvasFile_departmentId_idx" ON "CanvasFile"("departmentId");
CREATE INDEX "CanvasFile_workBoardTaskId_idx" ON "CanvasFile"("workBoardTaskId");
CREATE INDEX "CanvasFile_prodTaskId_idx" ON "CanvasFile"("prodTaskId");
CREATE TABLE "new_CanvasVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fileId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "label" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'auto',
    "docPath" TEXT NOT NULL,
    "docSize" BIGINT NOT NULL DEFAULT 0,
    "authorId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CanvasVersion_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "CanvasFile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CanvasVersion_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_CanvasVersion" ("authorId", "createdAt", "docPath", "docSize", "fileId", "id", "kind", "label", "version") SELECT "authorId", "createdAt", "docPath", "docSize", "fileId", "id", "kind", "label", "version" FROM "CanvasVersion";
DROP TABLE "CanvasVersion";
ALTER TABLE "new_CanvasVersion" RENAME TO "CanvasVersion";
CREATE INDEX "CanvasVersion_fileId_createdAt_idx" ON "CanvasVersion"("fileId", "createdAt");
CREATE TABLE "new_CanvasCommentAttachment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "commentId" TEXT NOT NULL,
    "storedFileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" BIGINT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CanvasCommentAttachment_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "CanvasComment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_CanvasCommentAttachment" ("commentId", "createdAt", "id", "mime", "name", "size", "storedFileId") SELECT "commentId", "createdAt", "id", "mime", "name", "size", "storedFileId" FROM "CanvasCommentAttachment";
DROP TABLE "CanvasCommentAttachment";
ALTER TABLE "new_CanvasCommentAttachment" RENAME TO "CanvasCommentAttachment";
CREATE INDEX "CanvasCommentAttachment_commentId_idx" ON "CanvasCommentAttachment"("commentId");
CREATE TABLE "new_DataRestoreRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL DEFAULT '',
    "rootRel" TEXT NOT NULL,
    "archiveName" TEXT NOT NULL DEFAULT '',
    "archiveSha256" TEXT NOT NULL DEFAULT '',
    "archiveSize" BIGINT NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'preview',
    "missingBefore" INTEGER,
    "missingAfter" INTEGER,
    "newMissing" TEXT NOT NULL DEFAULT '',
    "error" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" DATETIME
);
INSERT INTO "new_DataRestoreRun" ("appliedAt", "archiveName", "archiveSha256", "archiveSize", "createdAt", "error", "id", "missingAfter", "missingBefore", "newMissing", "rootRel", "status", "userId", "userName") SELECT "appliedAt", "archiveName", "archiveSha256", "archiveSize", "createdAt", "error", "id", "missingAfter", "missingBefore", "newMissing", "rootRel", "status", "userId", "userName" FROM "DataRestoreRun";
DROP TABLE "DataRestoreRun";
ALTER TABLE "new_DataRestoreRun" RENAME TO "DataRestoreRun";
CREATE INDEX "DataRestoreRun_rootRel_createdAt_idx" ON "DataRestoreRun"("rootRel", "createdAt");
CREATE INDEX "DataRestoreRun_createdAt_idx" ON "DataRestoreRun"("createdAt");
CREATE TABLE "new_DataFileVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rel" TEXT NOT NULL,
    "sha256" TEXT NOT NULL DEFAULT '',
    "size" BIGINT NOT NULL DEFAULT 0,
    "storedRel" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT 'restore',
    "runId" TEXT NOT NULL DEFAULT '',
    "userId" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "restoredAt" DATETIME
);
INSERT INTO "new_DataFileVersion" ("createdAt", "id", "reason", "rel", "restoredAt", "runId", "sha256", "size", "storedRel", "userId") SELECT "createdAt", "id", "reason", "rel", "restoredAt", "runId", "sha256", "size", "storedRel", "userId" FROM "DataFileVersion";
DROP TABLE "DataFileVersion";
ALTER TABLE "new_DataFileVersion" RENAME TO "DataFileVersion";
CREATE INDEX "DataFileVersion_rel_createdAt_idx" ON "DataFileVersion"("rel", "createdAt");
CREATE INDEX "DataFileVersion_runId_idx" ON "DataFileVersion"("runId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

