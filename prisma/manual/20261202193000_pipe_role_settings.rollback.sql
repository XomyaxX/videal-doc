-- Откат только новых колонок. Таблицу и данные плана по ролям не трогает.
ALTER TABLE "PipeRoleSettings" DROP COLUMN "nameMapJson";
ALTER TABLE "PipeRoleSettings" DROP COLUMN "directorFactEnabled";
ALTER TABLE "PipeRoleSettings" DROP COLUMN "directorPool";
