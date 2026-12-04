-- Флаг prod.dayplan_only (только «План дня» в «Производстве»). Аддитивно: одна новая таблица, существующие не меняются.
-- Применять после 20261111150000_pipeline_dayplan. Откат: DROP TABLE "ProdDayplanOnly".

-- CreateTable
CREATE TABLE "ProdDayplanOnly" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "dept" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProdDayplanOnly_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
