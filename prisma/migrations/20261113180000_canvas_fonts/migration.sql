-- Шрифты организации Холста (поток E). Аддитивно: одна новая таблица, существующие не меняются.
-- Применять только после дословного «да» владельца, выкат — Видеал.Док-разработчик. На прод из Grok Build не накатывать.
-- Идемпотентно: CREATE TABLE/INDEX IF NOT EXISTS.
-- Откат (старый код таблицу не читает): DROP TABLE "CanvasFont";

CREATE TABLE IF NOT EXISTS "CanvasFont" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "family" TEXT NOT NULL,
    "style" TEXT NOT NULL DEFAULT 'normal',
    "weight" INTEGER NOT NULL DEFAULT 400,
    "format" TEXT NOT NULL,
    "storedFileId" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "postscript" TEXT NOT NULL DEFAULT '',
    "fullName" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT '',
    "uploadedById" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" DATETIME
);

CREATE INDEX IF NOT EXISTS "CanvasFont_sha256_idx" ON "CanvasFont"("sha256");
CREATE INDEX IF NOT EXISTS "CanvasFont_deletedAt_family_idx" ON "CanvasFont"("deletedAt", "family");
CREATE INDEX IF NOT EXISTS "CanvasFont_uploadedById_idx" ON "CanvasFont"("uploadedById");
-- Один активный файл на контрольную сумму. Мягко удалённые строки той же суммы не мешают.
CREATE UNIQUE INDEX IF NOT EXISTS "CanvasFont_sha256_active_idx" ON "CanvasFont"("sha256") WHERE "deletedAt" IS NULL;
