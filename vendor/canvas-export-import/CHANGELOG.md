# Changelog — @videal-doc/canvas-export-import

Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/), версии — semver (до 1.0 минор может ломать API).
Время — Омск (UTC+6).

## [0.1.4] — 2026-11-10

Два бага от агента «презентации» (всплыли на 0.1.1, воспроизведены на 0.1.3: репро разработчика `ei013-test.mjs`, шаблоны `modules/templates/*`).

### Исправлено
- **`exportPdf` зависал на любом узле `image` и на image-заливке** (Node, в т.ч. PNG 10×10).
  - Причина: svg2pdf.js для `<image>` вызывает `ImageNode.getImageDimensions` — `new Image()` и ожидание `onload`/`onerror`. `Image` из jsdom (без npm-пакета `canvas`) не загружает `src` и не вызывает ни один обработчик.
  - Промис не завершался, event loop пустел, Node выходил с кодом 13 (unsettled top-level await). Вставала и общая очередь jsdom: следующие PDF в процессе тоже не выходили.
  - Исправление: в jsdom-окружении `Image` заменён шимом (`makeImageShim`). Он читает размер из заголовка data: URI (PNG/JPEG/WebP/GIF) и всегда вызывает `onload` или `onerror`. Если картинку не декодировать — она пропускается, приходит warning «картинка не декодирована для PDF».
  - Браузерный путь не был затронут (настоящий `Image`). Проверено в Chrome: PNG/JPEG/WebP × все fit × sync/async.
- **Веса 500/600 в PDF: текст пропадал / кириллица в мусор.**
  - Причина: svg2pdf склеивает ключ начертания `"500normal"`/`"600normal"` (и `"italic"` без italic-TTF). У jsPDF такого стиля нет: «Unable to look up font», подстановка Times (WinAnsi), кириллица теряется.
  - Исправление: перед svg2pdf вес и курсив сводятся к зарегистрированным начертаниям по правилам CSS font matching (`pickPdfFace`): ≤ 500 → сначала 400, ≥ 600 → сначала 700, нет курсива → прямое. При подмене — warning в `onWarning`.

### Добавлено
- `ExportTimeoutError` (`code: 'EXPORT_TIMEOUT'`, `status: 504`, `details: { stage, timeoutMs, assetId?, nodeIds?, page?, frameId? }`). Экспортируется из корня, `/node`, `/browser`.
- Опции `assetTimeoutMs` (деф. 15000, каждый вызов `resolveAsset`; exportPdf Node/браузер, exportPng, exportPngBrowser, prefetchAssets) и `pageTimeoutMs` (деф. 60000, рендер страницы PDF). `0`/`Infinity` — без таймаута.
  - Таймер — обычный `setTimeout` без `unref`: держит event loop и очищается после успеха.
- `PdfFont.weight` (100–900): свой TTF промежуточного веса (`{ family: 'Inter', weight: 500, data }`). Встраивается отдельным семейством «Inter 500».
- `ResolveAsset` может быть синхронным. MIME-алиасы `image/jpg`, `image/pjpeg`, `image/x-png`. `imageSize` понимает GIF.
- `collectAssetRefs`, `withTimeout`, `pickPdfFace`, `makeImageShim`, `DEFAULT_ASSET_TIMEOUT_MS`, `DEFAULT_PAGE_TIMEOUT_MS`.
- `SvgExportOptions.fontFace` — хук подмены начертания (его использует PDF).
- `scripts/tla-check.mjs` — чистый node-скрипт с top-level await (сценарий разработчика). Входит в `npm run smoke`.

### Совместимость
- Ломающих изменений API нет. Добавлены опции, типы и экспорты; тип `ResolveAsset` расширен.
- Изменения поведения:
  - зависший `resolveAsset` через 15 с даёт `ExportTimeoutError` (504);
  - в PDF вес 500 рисуется регуляром, 600 — болдом, и это приходит warning'ом;
  - курсив без italic-TTF рисуется прямым начертанием с warning (раньше — Times и потеря кириллицы).
- `npm run check`: сборка теперь идёт до тестов (тест top-level await запускает `dist`).

### Тесты
- 235 (было 198). Новый файл `test/v014.test.ts` — 37 тестов.
- Проверено на `pdfjs-dist` 6.5.438 и 4.10.38.
- Шаблоны `modules/templates/*` (6 шт., 16 страниц, 10 картинок) проходят `exportPdf`/`exportPng`.

## [0.1.3] — 2026-11-10

Спецификация `frameIds` от Видеал.Док-разработчика. Касается `exportPdf` (Node и браузер) и `buildPdf`; в остальных местах `frameIds` не принимается.

### Добавлено
- **`FrameNotFoundError`**: бросается, когда ни один id из непустого `frameIds` не найден.
  - Свойства: `code: 'FRAME_NOT_FOUND'`, `status: 422`, сообщение «фреймы не найдены: …».
  - `details: { missing: string[] }` — отсутствующие id без повторов, в порядке запроса.
  - Бросается до загрузки ассетов (`resolveAsset` не вызывается).
  - Экспортируется из корня пакета, как `EmptySceneError`.
- `resolveFrameIds(doc, frameIds)` — тот же разбор, доступен интегратору.

### Изменено
- Если не найдена только часть `frameIds`, PDF собирается из найденных. Недостающие id уходят одним предупреждением через `onWarning`: «фреймы не найдены и пропущены: …». Ассеты подгружаются только для найденных фреймов.
- Раньше, если ни один id не был найден, молча экспортировалась вся сцена. Теперь — ошибка 422.
- Без изменений: `frameIds` не задан или `[]` — вся сцена (страницы по умолчанию). Повторы в `frameIds` схлопываются.

### Совместимость
- API не ломается: добавлены новый класс ошибки и одна функция.
- Изменение поведения: `frameIds` целиком из несуществующих id теперь бросает `FrameNotFoundError` вместо PDF всей сцены. CRM уже сверяет `code`; INTEGRATION §1 — пример 422.

### Тесты
- 198 (было 190). Новый файл `test/v013.test.ts` — 8 тестов.
- Проверено на `pdfjs-dist` 6.5.438 и 4.10.38.

## [0.1.2] — 2026-11-10

По ответам Видеал.Док-разработчика (d9a4e7a8).

### Исправлено
- **Пустая сцена в PDF.** Раньше `exportPdf` (Node и браузер) для сцены без видимых узлов или с нулевым bbox выдавал страницу 1×1 pt. Теперь он бросает `EmptySceneError`, как и PNG-экспорт.
  - Свойства ошибки: `code: 'EMPTY_SCENE'`, `status: 422`, сообщение начинается с «пустая сцена».
  - Пустой фрейм в `frameIds` тоже даёт эту ошибку.
  - PNG-экспорт (`exportPng`, `exportPngWithInfo`, `exportPngBrowser`, `svgToPng` с SVG нулевого размера) раньше падал на сырой ошибке resvg «SVG has an invalid size», теперь бросает тот же `EmptySceneError`.
  - `sceneToSvg` и `renderSvg` по-прежнему не бросают ошибку; у `renderSvg()` (и `exportTargets()`) появился флаг `empty`.

### Добавлено
- `EmptySceneError` и `assertNotEmpty` в корне пакета.
- **importSvg:** `cx/cy/r` у `radialGradient` переносятся в `center/radius` (доли box узла). Только простой случай:
  - `gradientUnits="objectBoundingBox"` (по умолчанию) без `gradientTransform`;
  - умолчания cx/cy/r = 50%, fx/fy по умолчанию = cx/cy;
  - учитываются проценты и доли, href-наследование и поворот узла;
  - значения по умолчанию (0.5) полей не создают;
  - фокус `fx/fy`, отличный от центра, не переносится — с предупреждением.
  - `userSpaceOnUse` или `gradientTransform` → как раньше (эллипс по рамке узла) + предупреждение.

### Документация
- README и INTEGRATION:
  - подпись arrow/connector по умолчанию — 14 px, по центру, `#1E1E1E` (подтверждено разработчиком, вносится в SCHEMA §2.3);
  - `instance` страницей PDF не становится, только через явный `frameIds` (код так работал с 0.1.1, теперь покрыто тестом);
  - обработка `EMPTY_SCENE` → 422 в роуте.

### Совместимость
- Ломающих изменений API нет: экспортированные функции и сигнатуры те же, новые поля только добавлены.
- Изменение поведения:
  - `exportPdf` на пустой сцене бросает ошибку вместо PDF 1×1 pt;
  - у `exportPng` на пустой сцене поменялись класс и текст ошибки (было `Error: SVG has an invalid size`);
  - `importSvg` может выдавать radial с `center/radius` и новые предупреждения.

### Тесты
- 190 (было 173). Новый файл `test/v012.test.ts` — 17 тестов.
- Проверено на `pdfjs-dist` 6.5.438 и 4.10.38.

## [0.1.1] — 2026-11-10

Правки по SCHEMA.md v1.1 §2.3 и «Ответам интегратора» (INTEGRATION.md, §6).

### Исправлено
1. **Подписи `arrow` и `connector`**: Y.Text `text` нормализуется так же, как у `text`/`sticky` (`TEXT_NODE_TYPES`), и выводится в SVG/PNG/PDF по центру в середине пути (у `curve` — в t=0.5 кривой). Стиль по умолчанию: 14 px, по центру, `#1E1E1E`.
2. **`deltaToRuns`**: атрибуты Y.Text читаются как ключи `Partial<style>` через `normPartialStyle` (как `formatText` в modules/realtime). Больше не теряются `decoration`, `lineHeight`, `textCase`, `italic:false`. Quill-ключи (`bold`, `underline`, `strike`) — только алиасы, когда канонического ключа нет. Соседние одинаковые runs склеиваются.
3. **`deltaToRuns`**: не-строковый insert (embed) имеет длину 1 и попадает в `text` как U+FFFC (при отрисовке пропускается). Индексы — UTF-16 code units, end исключительно, совпадают с Y.Text. Тесты на эмодзи и embed.
4. **`indexAt`** выдавал `a0000`, а `fractional-indexing` этот ключ отвергает. Теперь ключи валидные (`a0`, `a1`, … `aA`), их генерирует `fractional-indexing` (CC0). Это касается и `importSvg`, и `importPdf`. Добавлены `indexKeys`, `isValidIndex`, `generateKeyBetween`, `generateNKeysBetween`, а у импортёров — опции `afterIndex`/`beforeIndex`.
5. **`toRawNode`** писал `imageFit`, теперь пишет `fit`. `SceneNode.imageFit` переименован в `SceneNode.fit`; `imageFit` читается только как алиас.
6. **`toRawNode`** больше не кладёт `text` и `runs` в поля Y.Map. Новые функции:
   - `toRawNodeParts(n)` → `{ fields, text?: { text, runs } }`;
   - `applyRunsToYText(ytext, text, runs)`: insert + `format` с ключами `Partial<style>`; граница внутри эмодзи расширяется до целого символа;
   - `runsToDelta(text, runs)` — для `applyDelta`;
   - `runStyleToAttrs`.
7. Задокументировано в JSDoc и README: `toRawNode(normalizeNode(x))` теряет неизвестные поля, поэтому функция только для новых узлов.
8. Новое:
   - `style.verticalAlign` (`top`/`middle`/`bottom`, только базовый стиль). Рендер в SVG и CSS (flex column).
   - `center`/`radius` у radial-градиента. Поддержка в SVG (`gradientTransform`), CSS (`radial-gradient(ellipse X% Y% at …)`) и PDF (svg2pdf, проверено растром).
9. Документация:
   - SCHEMA v1.1 вместо v0.2;
   - в INTEGRATION — новая `renderCanvasYjsPdf(fileId, frameIds?)` (`renderCanvasPdf` фазы 1 не трогаем) и ветвление роута по `engine`;
   - снимок — через `nodeToSnapshot` из modules/realtime.

### Изменено по §2.3 (сверка адаптера)
- PDF: страница — видимый `frame`/`section`/`component`, прямой ребёнок page; `instance` страницей больше не становится (п.15).
- sticky: без `w`/`h` — 240×240, текст по умолчанию `#1E1E1E`, `textAutoResize` по умолчанию `fixed`. У text по умолчанию явно `width` (п.6, п.16).
- polygon/star: `points` числом больше не читается как число вершин (п.9).
- mask: поле `maskType?: 'alpha'|'luminance'` (по умолчанию alpha; luminance → SVG-маска без `mask-type:alpha`) (п.8).
- Предупреждения:
  - `renderSvg().warnings`, `exportPngWithInfo().warnings` и `exportPdf({ onWarning })`;
  - о чём: `background-blur` не рисуется (п.13), `overrides` инстанса не применяются (п.14), обводка boolean строится не по результату (п.8).
- Без изменений поведения, подтверждено тестами:
  - angle — семантика CSS, по умолчанию 180°;
  - `layout: null` = none; строка в `align` — алиас, канон `{main, cross}`;
  - `clipContent`: true у frame/component/instance;
  - `connector.points[]` абсолютные;
  - `path` приоритетнее `points`;
  - σ = blur/2;
  - 1 px = 1 pt.

### Зависимости
- `fractional-indexing` ^4.0.0 (CC0-1.0, допущено SCHEMA §2.2 Q5) — runtime.
- `yjs` ^13.6.33 (MIT) — только dev, для тестов Y.Text.
- `@resvg/resvg-js` (MPL-2.0) остаётся немодифицированной зависимостью по решению SCHEMA v1.1 §2.3 / SEO. Это записано в LICENSES.md.

### Тесты
- 173 (было 141). Новый файл `test/schema-v11.test.ts` — 32 теста.
- Проверено на `pdfjs-dist` 6.5.438 и 4.10.38.

## [0.1.0] — 2026-11-10

Первая версия:
- `sceneToSvg`, `exportPng` (resvg), `exportPdf` (svg2pdf + jsPDF), `importSvg` (санитайзер + маппинг), `importPdf` (pdfjs-dist);
- `nodeToCss`, `colorFormats`, `nodeToSvgSnippet`, `distanceBetween`;
- 141 тест.
