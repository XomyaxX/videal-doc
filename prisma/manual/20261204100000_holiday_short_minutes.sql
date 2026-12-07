-- Сокращённые предпраздничные дни (ТК РФ ст. 95) в справочнике Holiday.
-- Аддитивно: одна колонка с DEFAULT 0; существующие строки получают 0 = полный день, поведение без данных не меняется.
-- На проде нет _prisma_migrations — применять вручную (после бэкапа, в окне Релиза):
--   sqlite3 /srv/videal-edo/data/videal.db < prisma/manual/20261204100000_holiday_short_minutes.sql
-- Повторный запуск упадёт на duplicate column — это признак, что миграция уже применена.

ALTER TABLE "Holiday" ADD COLUMN "shortMinutes" INTEGER NOT NULL DEFAULT 0;
