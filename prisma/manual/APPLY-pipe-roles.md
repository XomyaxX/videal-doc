# План по ролям (Максарг)

Аддитивная миграция: новые таблицы `PipeRoleNorm`, `PipeRoleAssign`, `PipeRoleLink`, `PipeRoleSettings`, `PipeRoleFact`, `PipeMonthLock`. Существующие таблицы не меняются, данные проектов «Мишки» / «Суперглазка» не удаляются (скрываются через `archivedAt` на копии при показе).

Применять только на копии или в окне выката по «да» владельца, через go.sh / prisma после репетиции.

```sh
sqlite3 "$DB" < prisma/manual/20261202180000_pipe_roles.sql
```

Откат:

```sh
sqlite3 "$DB" < prisma/manual/20261202180000_pipe_roles.rollback.sql
```
