-- Порядок: после 20261207170000_vacation_soft_delete (хотфикс #11).
-- Флаги одноразовой рассылки писем по графику отпусков.
-- Аддитивно: две nullable-колонки. Повторный запуск упадёт на duplicate column — миграция уже применена.
-- Выкат и этот SQL сами письма НЕ отправляют. Для графиков, которые уже в collecting/review/approved,
-- сразу ставим флаги (без рассылки), чтобы повторный проход статуса после выката не слал письма задним числом.
-- Черновики флаги не получают: письмо уйдёт при реальном переходе кадровика.
--   sqlite3 /srv/videal-edo/data/videal.db < prisma/manual/20261207180000_vacation_notify_flags.sql

ALTER TABLE "VacationSchedule" ADD COLUMN "collectingNotifiedAt" DATETIME;
ALTER TABLE "VacationSchedule" ADD COLUMN "approvedNotifiedAt" DATETIME;

UPDATE "VacationSchedule"
   SET "collectingNotifiedAt" = COALESCE("updatedAt", "createdAt")
 WHERE "collectingNotifiedAt" IS NULL
   AND "status" IN ("collecting", "review", "approved");

UPDATE "VacationSchedule"
   SET "approvedNotifiedAt" = COALESCE("approvedAt", "updatedAt", "createdAt")
 WHERE "approvedNotifiedAt" IS NULL
   AND "status" = "approved";
