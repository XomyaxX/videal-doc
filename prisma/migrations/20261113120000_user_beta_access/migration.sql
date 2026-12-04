-- Бета-доступ сотрудников (Холст, доска задач). Аддитивно: одна новая таблица, существующие не меняются.
-- Идемпотентно: CREATE TABLE/INDEX IF NOT EXISTS, INSERT OR IGNORE.
-- Конфликт с env: строка granted=0 перекрывает *_ALLOW_USER_IDS; без строки — запасной путь через env.
-- Посев: radle, belov, pulin, khozyainov (как в текущем .env прода) — только если пользователь есть в User.
-- Откат кода таблицу оставляет (старый код её не читает). При необходимости:
--   DELETE FROM "UserBetaAccess"; DROP TABLE "UserBetaAccess";

CREATE TABLE IF NOT EXISTS "UserBetaAccess" (
    "userId" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "grantedById" TEXT,
    "grantedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserBetaAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "UserBetaAccess_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    PRIMARY KEY ("userId", "feature")
);
CREATE INDEX IF NOT EXISTS "UserBetaAccess_feature_idx" ON "UserBetaAccess"("feature");
CREATE INDEX IF NOT EXISTS "UserBetaAccess_grantedById_idx" ON "UserBetaAccess"("grantedById");

INSERT OR IGNORE INTO "UserBetaAccess" ("userId", "feature", "granted", "grantedById", "grantedAt")
SELECT u.id, f.feature, 1, NULL, CURRENT_TIMESTAMP
FROM "User" u
JOIN (
  SELECT 'canvas' AS feature
  UNION ALL
  SELECT 'work_board'
) AS f
WHERE u.id IN (
  'cmtcq53gj000n12e03x8a9skx',
  'cmulfpicf003d12aq0qo1tdut',
  'cmv2g039w00jk12dhiabn8c94',
  'cmtcq53ex000l12e0ge9tzzqt'
);
