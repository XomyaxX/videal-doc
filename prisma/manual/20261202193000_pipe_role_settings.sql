-- Аддитивно: новые поля настроек отдела. Существующие строки получают значения по умолчанию
-- (общий пул, факт режиссёра выкл, сопоставление имён пустое). Ничего не удаляется.
ALTER TABLE "PipeRoleSettings" ADD COLUMN "directorPool" TEXT NOT NULL DEFAULT 'shared';
ALTER TABLE "PipeRoleSettings" ADD COLUMN "directorFactEnabled" BOOLEAN NOT NULL DEFAULT 0;
ALTER TABLE "PipeRoleSettings" ADD COLUMN "nameMapJson" TEXT NOT NULL DEFAULT '{}';
