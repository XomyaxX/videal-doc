# План

Чистые правила отдельно от Prisma и React, чтобы их гоняли тесты без базы и без браузера. Сервер вызывает те же функции, что и лента.

## Данные

Новые таблицы, существующие не меняются:

- `VacationSchedule` — год, статус, режим лимита, N, дедлайн, кто создал, кто утвердил;
- `VacationMember` — состав;
- `VacationPeriod` — отрезок отсутствия одного сотрудника (`startYmd`/`endYmd` включительно), `agreedEarly`, источник `manual | wish | proposed | import`;
- `VacationBlackout` — название, причина, даты;
- `VacationChange` — актёр, чей отпуск, действие, JSON «было» и «стало».

Параллельно строка в `AuditLog`. Откат — `DROP TABLE` в обратном порядке.

Праздники читаются запросом к `Holiday` на интервал `01.01.Y … 31.01.Y+1`, удалённые строки не берутся.

## Код

- `src/lib/vacation/dates.ts` — даты строками `YYYY-MM-DD`, арифметика через UTC, без пояса.
- `src/lib/vacation/rules.ts` — ст. 115, 120, 122, 123, 125, лимит, закрытые периоды.
- `src/lib/vacation/propose.ts` — жадное размещение.
- `src/lib/vacation/parse.ts` и `match.ts` — импорт и фамилии.
- `src/lib/vacation/gestures.ts` — сдвиг, растяжение, разрез, склейка.
- `src/lib/vacation/fixture.ts` — таблица владельца, в базу не пишется.
- `src/lib/vacation/service.ts` — права, транзакции, аудит. Клиент этот файл не импортирует.
- `export-xlsx.ts`, `export-pdf.tsx` — форма Т-7.
- Страницы `src/app/(office)/documents/vacations/**` и маршруты `src/app/api/vacations/**`.

Лента — клиентский компонент на pointer events. Анимация — CSS transition `left`/`width`/`transform`, без новой зависимости: `framer-motion` в проекте нет. Жест сначала считается теми же `rules.ts`. Жёсткий отказ не вызывает сохранение. Мягкий отказ ждёт `confirmSoft`, сервер тогда проставляет `agreedEarly` и проверяет ещё раз.

## Права

`canManageVacations`: супер-админ или право `docs.manage` / `users.manage` / `hrdocs.review`. Сотрудник пишет только свою строку и только в `draft` и `collecting`.

## Проверка

Юнит-тесты правил, парсера, предложения и жеста «перетащил → отказ → окно» через jsdom и React. В `npm test` эти файлы добавлены. Отдельно: `eslint` по новым файлам, `tsc --noEmit`, `npm run build`. Миграцию на боевую базу не накатываем.

## Что сознательно не делаем

Не добавляем `shortMinutes`. Не наполняем `Holiday` 2027 годом. Не реализуем отзыв отпуска. Не подключаемся к серверам и не деплоим.
