-- Аддитивная миграция «Холст» 2.1b: конвейер ассетов (SCHEMA v1.2 §3.4).
-- Только ADD COLUMN в CanvasAsset (5 колонок, у NOT NULL есть DEFAULT). Существующие строки и данные не меняются.
-- Накатывать на офисную базу только по videal-doc-deploy и после дословного «да» владельца.

-- AlterTable
ALTER TABLE "CanvasAsset" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'image';
ALTER TABLE "CanvasAsset" ADD COLUMN "posterFileId" TEXT;
ALTER TABLE "CanvasAsset" ADD COLUMN "originalFileId" TEXT;
ALTER TABLE "CanvasAsset" ADD COLUMN "sourceRef" TEXT;
ALTER TABLE "CanvasAsset" ADD COLUMN "name" TEXT NOT NULL DEFAULT '';
