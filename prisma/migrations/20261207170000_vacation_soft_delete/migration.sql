-- График отпусков: мягкое удаление графика. Аддитивно: две колонки, существующие строки не меняются
-- (deletedAt = NULL — график виден, deletedById = ''). Старый код колонки не читает.
-- Откат: prisma/manual/20261207170000_vacation_soft_delete.rollback.sql

ALTER TABLE "VacationSchedule" ADD COLUMN "deletedAt" DATETIME;
ALTER TABLE "VacationSchedule" ADD COLUMN "deletedById" TEXT NOT NULL DEFAULT '';
