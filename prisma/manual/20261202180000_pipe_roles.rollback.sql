-- Откат аддитивных таблиц плана по ролям. Существующие таблицы CRM не трогает.
DROP TABLE IF EXISTS "PipeMonthLock";
DROP TABLE IF EXISTS "PipeRoleFact";
DROP TABLE IF EXISTS "PipeRoleLink";
DROP TABLE IF EXISTS "PipeRoleSettings";
DROP TABLE IF EXISTS "PipeRoleAssign";
DROP TABLE IF EXISTS "PipeRoleNorm";
