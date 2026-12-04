-- Откат только таблиц сброса пароля. Пользователи и хеши паролей не трогаются.
DROP TABLE IF EXISTS "PasswordResetToken";
DROP TABLE IF EXISTS "PasswordResetRequest";
