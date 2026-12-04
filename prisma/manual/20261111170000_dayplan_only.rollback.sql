-- Откат флага prod.dayplan_only. Снимок БД перед откатом обязателен. Записи аудита остаются.
DROP TABLE IF EXISTS "ProdDayplanOnly";
