-- График отпусков: мягкое удаление графика (deletedAt, deletedById). Аддитивно, существующие строки не меняются.
-- На проде нет _prisma_migrations — применять вручную после бэкапа, в окне Релиза (go.sh пакета делает это сам):
--   sqlite3 /srv/videal-edo/data/videal.db < prisma/manual/20261207170000_vacation_soft_delete.sql
-- Повторный запуск упадёт на duplicate column — значит, уже применено.

ALTER TABLE "VacationSchedule" ADD COLUMN "deletedAt" DATETIME;
ALTER TABLE "VacationSchedule" ADD COLUMN "deletedById" TEXT NOT NULL DEFAULT '';
