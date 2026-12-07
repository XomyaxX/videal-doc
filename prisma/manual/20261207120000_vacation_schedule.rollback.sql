-- Откат графика отпусков. Удаляет только таблицы модуля, пользователей и Holiday не трогает.
DROP TABLE IF EXISTS "VacationChange";
DROP TABLE IF EXISTS "VacationBlackout";
DROP TABLE IF EXISTS "VacationPeriod";
DROP TABLE IF EXISTS "VacationMember";
DROP TABLE IF EXISTS "VacationSchedule";
