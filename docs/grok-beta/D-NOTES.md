# Заметки потока D (спорное и запретное)

Дата: 13.11.2026, Asia/Omsk. Выкат не делался.

## Почему короткая точка в NodeView

`NodeView` рисует `vector` только по `points` и не смотрит на `path`, хотя в схеме путь — канон. Иконки, blob и рамки мокапов без этого невидимы. В `NodeView` добавлен узкий вызов `VectorPathShape` / `ConnectorShape`. Логику попадания (marquee, hitIdAt, PNG-альфа) не менял.

## Autoflow и перетаскивание

Стрелка следует за объектами на отрисовке (`renderIx` уже содержит и свой drag, и чужой). Запись рамки коннектора — origin `plugin-follow`, его нет в `trackedOrigins` UndoManager, поэтому перенос объектов остаётся одним шагом undo, а линия пересчитывается. Жесты выделения в `DesignHost` не правил.

## Не делал, это чужие пункты

- Обрезка и замена картинки — нужны были бы, чтобы кадрировать фото под экран мокапа. Мокап оборачивает узел как есть, без crop.
- Повторный клик по слоям и Ctrl+клик внутрь группы — не трогал. Похожие слои ставят выделение через переданный `setSelected`.
- Плеер видео и «Для всех» — не трогал.

## Фотосток

Unsplash и любой внешний фото-API не подключал: нужен ключ и слово владельца. Читаем только `GET /api/library`. Копирование байтов в ассет холста — тот же путь, что кнопка «Фото» (`postCanvasUpload`), библиотеку не изменяем.

## Текст по дуге

Буквы — отдельные узлы `text` в группе, ширина глифа в тестах — оценка `0.56em`, в UI — `canvas.measureText`. Экспорт уже умеет такие тексты. `Konva.TextPath` не использовал: его не видно в SVG-экспорте пакета.

## Зависимости

В задании разрешены: `culori`, `@iconify/utils`, `@iconify-json/lucide`, `@iconify-json/mdi`, `@iconify-json/tabler`, `@iconify-json/ph`. `@iconify/react` не ставил — в рантайме иконки не качаем.

## npm install не утвердили

Хотел запустить (сеть, реестр npm), сессия отклоняла команду без исполнителя, который мог бы нажать «разрешить»:

`TMPDIR=/srv/grok-work/grok-D/.tmp npm_config_cache=/srv/grok-work/grok-D/.npm-cache NEXT_TELEMETRY_DISABLED=1 npm install --save @iconify/utils @iconify-json/lucide @iconify-json/mdi @iconify-json/tabler @iconify-json/ph`

Зачем: офлайн-наборы MDI, Tabler, Phosphor и утилиты Iconify. Обход (другая команда, прокси, скачивание вручную) не делал.

Пока Lucide собран из уже установленного `lucide-react` (ISC) в `src/lib/canvas-design/plugins/data/lucide.json`. Вкладки MDI / Tabler / Phosphor в панели есть и честно пишут, что пакета нет. После утверждения npm install их можно подключить в `design/plugins/icons/load.ts`.

## Нижняя панель потока C

На 13.11.2026 16:04 (Омск) в ветке `grok/D-plugins` нет каталога `src/lib/canvas-design/view-proto/` и файлов `toolbar-api.ts`, `actions-search.ts`, `resources-panel.ts`. Они есть в клоне потока C. Сюда их не копировал: панель принадлежит C, копия даст конфликт при слиянии.

Свою нижнюю панель и второй док не собирал. Кнопка «Плагины» (Shift+P) остаётся.

Контракт снят с кода C, реализации не переносились.

Id ядра занимать нельзя: `select`, `hand`, `frame`, `section`, `slice`, `rect`, `line`, `arrow`, `ellipse`, `image`, `text`, `actions`, `comment`, `resources`. `registerToolbarItem` такой id молча отбрасывает. Кнопку «Ресурсы» C уже рисует (`id` `resources`, хоткей Shift+I). D её не регистрирует и Shift+I не занимает. Shift+P на пункт панели тоже не вешается: его слушает текущая панель плагинов.

Единственный пункт тулбара D: `{ id: "text-arc", group: "text", menu: "text", label: "Текст по дуге", order: 20, editOnly: true, icon: "textArc", kind: "tool", run }`. `run` открывает плагин `arc`. Отдельной кнопки и хоткея нет. Голая T остаётся редактору.

`registerAction`: все плагины, группа «Плагины», id из `catalog.ts` (в том числе `tidy` и `arc`). Поиск C идёт по подписи, группе, словам и подсказке.

`registerResource`: те же плагины, вкладка `plugins`. Компоненты и ассеты — не зона D.

После слияния редактор (не зритель и не уровень модуля) вызывает `installPluginCommands` из `src/lib/canvas-design/plugins/commands.ts` и передаёт три функции регистрации C плюс `openPlugin`. Возврат этой функции снимает регистрацию. Пока файлов C в ветке нет, плагины открываются из панели Shift+P. Выделение после «Прибрать» не меняется.

## Команды, которые правила сессии не дали бы запустить

Не требовались. `sudo`, `systemctl`, `ssh`, `curl`, `docker`, `git push` не вызывал.


## SEO 13.11.2026 14:05 Asia/Omsk — пакеты поставлены

Просьба на `npm install` офлайн-наборов иконок одобрена и выполнена SEO в клоне `/srv/grok-work/grok-D` (кэш `.npm-cache`, TMPDIR `.tmp`, не на `/`). Выката нет.

Лицензии проверены по npm registry и установленным package.json:

- `@iconify-json/mdi@1.2.3` — Apache-2.0
- `@iconify-json/tabler@1.2.45` — MIT
- `@iconify-json/ph@1.2.2` — MIT
- `@iconify-json/lucide@1.2.154` — ISC
- `@iconify/utils@3.1.7` — MIT
- `culori@4.0.2` — MIT (был в той же просьбе и в задании потока)

Пакеты стоят в `node_modules` и прописаны в `package.json`. Можно подключать MDI / Tabler / Phosphor / Lucide (Iconify) в `design/plugins/icons/load.ts`. Коммитить зависимость — потоку D после своих тестов.
