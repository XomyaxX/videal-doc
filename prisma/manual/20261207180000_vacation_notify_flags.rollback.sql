-- Откат флагов рассылки графика отпусков. Нужен SQLite ≥ 3.35 (на 51 — 3.37.2).
-- Сначала откатить код: старый Prisma Client колонки не читает, поэтому они старому коду не мешают.
--   sqlite3 /srv/videal-edo/data/videal.db < prisma/manual/20261207180000_vacation_notify_flags.rollback.sql

ALTER TABLE "VacationSchedule" DROP COLUMN "collectingNotifiedAt";
ALTER TABLE "VacationSchedule" DROP COLUMN "approvedNotifiedAt";
