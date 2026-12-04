-- Аддитивная миграция «Холст» 2.1-a «Облик и доступ»: приватность и «Поделиться» (SCHEMA v1.3 §3.6–3.7),
-- участники и ответственный (v1.2 §3.3), комментарии дизайна: ответы, упоминания, вложения (v1.2 §3.2).
-- Только ADD COLUMN (у NOT NULL есть DEFAULT, FK-колонки — NULL) и CREATE TABLE/INDEX. Удалений и переименований нет.
-- Один UPDATE новых колонок: существующие холсты → visibility='crm' (режим совместимости, видимость как до v1.3)
-- и пустой ownerId ← updatedById (SCHEMA v1.3 §3.6 «Миграция существующих файлов»).
-- Откат: удалить новые колонки и таблицы (старые данные не менялись, кроме заполнения пустого ownerId).
-- Накатывать на офисную базу только по videal-doc-deploy и после дословного «да» владельца.

-- CanvasFile: видимость, роль отдела, ответственный
ALTER TABLE "CanvasFile" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'private';
ALTER TABLE "CanvasFile" ADD COLUMN "departmentRole" TEXT NOT NULL DEFAULT 'viewer';
ALTER TABLE "CanvasFile" ADD COLUMN "responsibleId" TEXT REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CanvasMember: кто добавил
ALTER TABLE "CanvasMember" ADD COLUMN "addedById" TEXT REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CanvasComment: ответы, якорь к узлу, страница, правка, кто решил
ALTER TABLE "CanvasComment" ADD COLUMN "parentId" TEXT;
ALTER TABLE "CanvasComment" ADD COLUMN "anchor" TEXT NOT NULL DEFAULT 'point';
ALTER TABLE "CanvasComment" ADD COLUMN "dx" REAL;
ALTER TABLE "CanvasComment" ADD COLUMN "dy" REAL;
ALTER TABLE "CanvasComment" ADD COLUMN "pageId" TEXT;
ALTER TABLE "CanvasComment" ADD COLUMN "editedAt" DATETIME;
ALTER TABLE "CanvasComment" ADD COLUMN "resolvedById" TEXT REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "CanvasCommentMention" (
    "commentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "notifiedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("commentId", "userId"),
    CONSTRAINT "CanvasCommentMention_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "CanvasComment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CanvasCommentMention_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CanvasCommentAttachment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "commentId" TEXT NOT NULL,
    "storedFileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CanvasCommentAttachment_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "CanvasComment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CanvasFavorite" (
    "userId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("userId", "fileId"),
    CONSTRAINT "CanvasFavorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CanvasFavorite_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "CanvasFile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CanvasCommentMention_userId_idx" ON "CanvasCommentMention"("userId");
CREATE INDEX "CanvasCommentAttachment_commentId_idx" ON "CanvasCommentAttachment"("commentId");
CREATE INDEX "CanvasFavorite_fileId_idx" ON "CanvasFavorite"("fileId");

-- Режим совместимости для существующих холстов (все строки на момент миграции; новые получат DEFAULT 'private').
UPDATE "CanvasFile" SET "visibility" = 'crm';
UPDATE "CanvasFile" SET "ownerId" = "updatedById" WHERE "ownerId" IS NULL AND "updatedById" IS NOT NULL;
