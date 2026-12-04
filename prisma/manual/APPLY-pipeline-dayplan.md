# План дня пайплайна — применение SQL

`20261111150000_pipeline_dayplan.sql` совпадает с
`prisma/migrations/20261111150000_pipeline_dayplan/migration.sql`.

Аддитивно: только `CREATE TABLE` шести новых таблиц (`PipeDayProject`, `PipeDayMember`,
`PipeDayEntry`, `PipeDayClose`, `PipeDaySettings`, `PipeDayPlanner`) и `CREATE INDEX` к ним.
Существующие таблицы не меняются. Внешние ключи — на `User(id)` и на новые таблицы.

На проде нет `_prisma_migrations`, схема ведётся вручную: накатывать SQL напрямую,
не `prisma migrate deploy` и не `db push` (db push тоже сработает, но SQL — единый путь с откатом).
Применять после `20261109120000_inventory_rounds`.

## Перед применением
1. Остановить `videal-edo`.
2. Снимок БД: `cp data/videal.db "/srv/backups/videal.db.bak-$(date +%Y%m%d%H%M)-pipeline-dayplan"` (НЕ на `/`, там нет места).

## Применение
```bash
sqlite3 data/videal.db < prisma/manual/20261111150000_pipeline_dayplan.sql
sqlite3 data/videal.db "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'PipeDay%' ORDER BY name;"   # 6 строк
```
Повторный запуск упадёт на `CREATE TABLE` — это ожидаемо, второй раз не запускать.

## Права
Право `pipeline.plan` появляется в списке «Роли и уровни доступа», но никому не выдаётся.
Планировщика отдела назначает суперадмин (или роль с `roles.manage`) в «План дня → Проекты и настройки →
Планировщики отдела» — это строка `PipeDayPlanner(dept, userId)`, роль человека не меняется.

## Откат
Код: вернуть прежнюю сборку. Таблицы можно оставить (старый код их не читает) либо, после снимка БД:
```bash
sqlite3 data/videal.db < prisma/manual/20261111150000_pipeline_dayplan.rollback.sql
```
