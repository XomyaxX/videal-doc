-- Откат «Плана дня». Снимаются только шесть таблиц PipeDay* (и их индексы).
-- Данные плана/факта пропадут; записи журнала (AuditLog, action pipeday.*) остаются.
-- Снимок БД перед откатом обязателен.

DROP TABLE IF EXISTS "PipeDayEntry";
DROP TABLE IF EXISTS "PipeDayMember";
DROP TABLE IF EXISTS "PipeDayClose";
DROP TABLE IF EXISTS "PipeDayPlanner";
DROP TABLE IF EXISTS "PipeDaySettings";
DROP TABLE IF EXISTS "PipeDayProject";
