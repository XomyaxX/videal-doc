-- Откат 20261204100000_holiday_short_minutes. Сначала откатить код (старый Prisma Client колонку не читает,
-- поэтому колонка старому коду не мешает — откат БД не обязателен). Нужен SQLite ≥ 3.35 (на 51 — 3.37.2).
--   sqlite3 /srv/videal-edo/data/videal.db < prisma/manual/20261204100000_holiday_short_minutes.rollback.sql
-- Данные сокращённых дней (строки short_day) удаляются отдельно скриптом данных --rollback ДО этого шага.

ALTER TABLE "Holiday" DROP COLUMN "shortMinutes";
