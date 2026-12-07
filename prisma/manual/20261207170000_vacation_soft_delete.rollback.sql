-- Откат 20261207170000_vacation_soft_delete. Сначала откатить код: старый Prisma Client колонки не читает,
-- поэтому откат БД не обязателен. ВНИМАНИЕ: после отката кода мягко удалённые графики снова видны и учитываются.
-- Перед DROP проверить: SELECT id,title,deletedAt FROM VacationSchedule WHERE deletedAt IS NOT NULL;
-- Нужен SQLite >= 3.35 (на 51 — 3.37.2).

ALTER TABLE "VacationSchedule" DROP COLUMN "deletedById";
ALTER TABLE "VacationSchedule" DROP COLUMN "deletedAt";
