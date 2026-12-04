-- Графики студии: устойчивая ротация (DutyEpoch). Аддитивно: одна новая таблица и один уникальный индекс.
-- Существующие таблицы, колонки и данные не меняются. На проде нет _prisma_migrations: накатывать sqlite3 напрямую,
-- не prisma migrate deploy. Применять только после «да» владельца и бэкапа (go.sh --apply делает это сам).
-- Откат: 20261202150000_duty_epoch.rollback.sql (старый код таблицу не читает, откат БД не обязателен).
CREATE TABLE "DutyEpoch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "startYmd" TEXT NOT NULL,
    "order" TEXT NOT NULL DEFAULT '[]',
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "DutyEpoch_kind_startYmd_key" ON "DutyEpoch"("kind", "startYmd");
