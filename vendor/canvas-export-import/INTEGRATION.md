# Интеграция в CRM Видеал.Док

Пакет `@videal-doc/canvas-export-import` **0.1.4** работает с документом холста `engine=yjs` (фаза 2, konva+Yjs) по **SCHEMA.md v1.1** §2, §2.1, §2.2, §2.3. Что изменилось с 0.1.0 — `CHANGELOG.md`.
Холсты `engine=excalidraw` (фаза 1) пакет не открывает и не конвертирует.
Модуль ничего не меняет в CRM сам. Всё ниже делает интегратор в своей ветке.

## 1. Куда положить

Вариант A (рекомендую): готовый пакет через vendor.

1. Скопировать содержимое архива в `vendor/canvas-export-import/` в корне CRM. Нужны `package.json`, `dist/`, `LICENSES.md`, `README.md`. Исходники и тесты нужны только для ревью.
2. В `package.json` CRM добавить `"@videal-doc/canvas-export-import": "file:vendor/canvas-export-import"`.
3. Писать тонкие обёртки в `src/lib/canvas/`. Только там CRM импортирует пакет:

| Файл | Что делает |
|---|---|
| `src/lib/canvas/export.ts` (server-only) | Загружает снимок (§3), передаёт `resolveAsset` (§4) и вызывает `exportPng` / `exportPdf` / `sceneToSvg` из `@videal-doc/canvas-export-import/node`. |
| `src/lib/canvas/import.ts` (server-only) | Вызывает `importSvg` / `importPdf`, сохраняет `assets` через `files.ts` и возвращает узлы для вставки в Y.Doc. |
| `src/lib/canvas/inspect.ts` | Реэкспортирует `nodeToCss`, `colorFormats`, `distanceBetween`, `nodeToSvgSnippet` из корня пакета. Корень изоморфный, без node-модулей, его можно импортировать в client-компоненты. |
| `src/lib/pdf/render.ts` | Добавить **новую** функцию `renderCanvasYjsPdf(fileId, frameIds?)` → `Buffer` (пример ниже). Существующую `renderCanvasPdf(data: CanvasPdfData)` фазы 1 (excalidraw, @react-pdf, PNG от клиента) и остальные `render*Pdf` **не трогать** (SCHEMA v1.1 §2.3 п.18). |

`renderCanvasYjsPdf` и ветвление роута:

```ts
// src/lib/pdf/render.ts — добавить, ничего существующего не меняя
import "server-only";
import { readFileSync } from "fs";
import path from "path";
import { exportPdf } from "@videal-doc/canvas-export-import/node";
import { loadCanvasYjsSnapshot, resolveCanvasAsset } from "@/lib/canvas/export"; // §4

const FONTS = () => [
  { family: "DejaVu Sans", data: readFileSync(path.join(process.cwd(), "src/fonts/DejaVuSans.ttf")) },
  { family: "DejaVu Sans", style: "bold" as const, data: readFileSync(path.join(process.cwd(), "src/fonts/DejaVuSans-Bold.ttf")) },
];

/**
 * PDF холста engine=yjs: страница = видимый frame/section/component — ребёнок page; instance — только явно через frameIds.
 * 1 px = 1 pt. Пустая сцена/фрейм → EmptySceneError (code 'EMPTY_SCENE'); ни один frameIds не найден →
 * FrameNotFoundError (code 'FRAME_NOT_FOUND', details.missing) — роут отвечает 422 на оба. Часть frameIds не найдена —
 * PDF из найденных, недостающие — в onWarning. frameIds [] / undefined — вся сцена.
 * 0.1.4: завис resolveAsset (> assetTimeoutMs, деф. 15 с) или рендер страницы (> pageTimeoutMs, деф. 60 с) →
 * ExportTimeoutError (code 'EXPORT_TIMEOUT', status 504, details: stage/assetId/nodeIds/page/frameId).
 * Веса без своего TTF (500/600…) → ближайший зарегистрированный + onWarning; свой вес: { family, weight: 500, data }.
 */
export async function renderCanvasYjsPdf(fileId: string, frameIds?: string[]): Promise<Buffer> {
  const doc = await loadCanvasYjsSnapshot(fileId);
  const pdf = await exportPdf(doc, {
    frameIds, fonts: FONTS(),
    assetTimeoutMs: 15_000, pageTimeoutMs: 60_000, // дефолты 0.1.4, можно не указывать
    resolveAsset: (assetId) => resolveCanvasAsset(fileId, assetId),
    onWarning: (w) => console.warn(`[canvas-pdf] ${fileId}: ${w}`),
  }); // вызовы уже сериализованы внутри пакета (глобальный jsdom)
  return Buffer.from(pdf);
}

// src/app/api/canvas/[id]/export/pdf/route.ts — ветвление по движку + 422 на пустую сцену (PNG и PDF одинаково)
// const file = await getCanvasFile(user, id);            // права: canvas.view / роль viewer+
// try {
//   return file.engine === "yjs"
//     ? pdfResponse(await renderCanvasYjsPdf(file.id, frameIds))
//     : pdfResponse(await renderCanvasPdf(dataFromClient)); // фаза 1 — как сейчас
// } catch (e) {
//   if ((e as { code?: string }).code === "EMPTY_SCENE") return NextResponse.json({ error: "Пустая сцена — нечего экспортировать" }, { status: 422 });
//   if ((e as { code?: string }).code === "FRAME_NOT_FOUND") // ни один из frameIds не найден
//     return NextResponse.json({ error: "Фреймы не найдены", missing: (e as { details: { missing: string[] } }).details.missing }, { status: 422 });
//   if ((e as { code?: string }).code === "EXPORT_TIMEOUT") // 0.1.4: завис ассет или рендер страницы
//     return NextResponse.json({ error: "Экспорт не уложился во время", details: (e as { details: unknown }).details }, { status: 504 });
//   throw e;
// }
```

Вариант B: копия исходников.

1. Положить `src/*` пакета в `src/lib/canvas/export-import/`.
2. Внутренние импорты написаны с расширением `.js` (NodeNext). В Next/TS с `moduleResolution: "bundler"` они резолвятся в `.ts`; это надо проверить через `tsc --noEmit` и `next build`.
3. Файлы `src/node/*` импортировать только из серверного кода: route handlers и `server-only`.

Точки входа пакета:

| Вход | Где можно | Что содержит |
|---|---|---|
| `.` | везде | Адаптер, SVG-экспорт, санитайзер, импорт SVG, `importPdfWith` (рендерер подставляется), inspect. |
| `./node` | только сервер | `exportPng` (resvg), `exportPdf` (jsdom + svg2pdf + jsPDF), `importPdf` (pdfjs + @napi-rs/canvas). |
| `./browser` | только клиент | `exportPdf` с DOM браузера, `exportPngBrowser` (canvas), `importPdf` с `workerSrc`. |

SCHEMA §4: «PNG/SVG на клиенте». Для этого подходят `sceneToSvg` и `exportPngBrowser` из `./browser`. Серверный `exportPng` (resvg) нужен там, где нужен детерминированный результат: превью `thumbFileId`, вложения, API.

## 2. npm-зависимости (добавить в CRM)

| Пакет | Версия | Лицензия | Где нужен |
|---|---|---|---|
| `@resvg/resvg-js` | ^2.6.2 | MPL-2.0 — принято немодифицированной зависимостью (SCHEMA v1.1 §2.3, LICENSES.md) | PNG на сервере |
| `@napi-rs/canvas` | ^0.1.65 или ^1 | MIT | растр страниц PDF, метрики текста |
| `fractional-indexing` | ^4.0.0 | CC0-1.0 (SCHEMA §2.2 Q5; та же, что в realtime) | валидные `index` у импортированных узлов |
| `jsdom` | ^31 | MIT | DOM для svg2pdf в Node |
| `jspdf` | ^4.2.1 | MIT | PDF |
| `svg2pdf.js` | ^2.9.0 | MIT | SVG → PDF |
| `pdfjs-dist` | >=4.10.38 <7 | Apache-2.0 | импорт PDF |

- `pdfjs-dist` в CRM уже стоит 4.10.38. Пакет 0.1.4 проверен на 4.10.38 и на 6.5, оба прогона 235/235. Обновлять pdfjs в CRM не нужно, npm дедуплицирует.
- `jimp` и `sharp` пакету не нужны. Размеры картинок при импорте читаются из заголовков PNG, JPEG, GIF и WebP.
- Node ≥ 22.13 (`engines`).
- Linux x64 glibc. Бинарники берутся из `@resvg/resvg-js-linux-x64-gnu` и `@napi-rs/canvas-linux-x64-gnu`. Для alpine/musl нужны другие optional-пакеты.

## 3. `next.config.ts`

```ts
serverExternalPackages: [
  /* уже есть: */ "@prisma/client", "@react-pdf/renderer", "jimp", "exceljs", "nodemailer", "web-push",
  "@videal-doc/canvas-export-import", "@resvg/resvg-js", "@napi-rs/canvas", "jsdom", "jspdf", "svg2pdf.js", "pdfjs-dist",
],
outputFileTracingIncludes: {
  "/api/canvas/**": [
    "./src/fonts/DejaVuSans*.ttf",
    "./node_modules/@resvg/resvg-js-linux-x64-gnu/*.node",
    "./node_modules/@napi-rs/canvas-linux-x64-gnu/*.node",
    "./node_modules/pdfjs-dist/legacy/build/**",
    "./node_modules/pdfjs-dist/standard_fonts/**",
    "./node_modules/pdfjs-dist/cmaps/**",
  ],
},
```

- При `output: "standalone"` трассировка не видит динамические `import()`, `.node`-файлы и шрифты. После `next build` проверить, что всё перечисленное есть в `.next/standalone/node_modules`.
- Шрифты передавать явно. В CRM есть `src/fonts/DejaVuSans.ttf` и `DejaVuSans-Bold.ttf`:
  - PNG: `exportPng(doc, { fontFiles: [...] })`;
  - PDF: `exportPdf(doc, { fonts: [{ family: 'DejaVu Sans', data: readFileSync(regular) }, { family: 'DejaVu Sans', style: 'bold', data: readFileSync(bold) }] })`.

  По умолчанию берутся системные `/usr/share/fonts/truetype/dejavu/*`. На сервере их может не быть.
- В браузере `importPdf` из `./browser` требует `workerSrc`. Воркер `pdfjs-dist/legacy/build/pdf.worker.min.mjs` раздавать со своего домена (`/public/` или import `?url`), без CDN.

## 4. Данные: снимок, ассеты, сохранение импорта

Снимок (`GET /api/canvas/:id/doc` или `doc.bin` на сервере). Рекомендуемый путь — **`nodeToSnapshot` из modules/realtime**: один источник `text` + `runs` для всех модулей.

```ts
import * as Y from "yjs";
import { getNodes, nodeToSnapshot } from "@videal-doc/canvas-realtime";   // modules/realtime
import type { RawDoc } from "@videal-doc/canvas-export-import";

export async function loadCanvasYjsSnapshot(fileId: string): Promise<RawDoc> {
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, await readDocBin(fileId));
  const nodes: Record<string, unknown> = {};
  for (const [id, n] of getNodes(ydoc).entries()) nodes[id] = nodeToSnapshot(n); // text строкой + runs[] из атрибутов Y.Text
  return { nodes };
}
```

Запасной путь без realtime: отдать адаптеру сам `Y.Text` (или его `toDelta()`), он вызовет `deltaToRuns`:

```ts
for (const [id, v] of ydoc.getMap("nodes").entries()) {
  const m = v as Y.Map<unknown>;
  nodes[id] = { ...m.toJSON(), text: m.get("text") };     // Y.Text → deltaToRuns внутри normalizeNode
}
```

Текст есть у `text`, `sticky` и у **подписей `arrow` / `connector`** (тот же `text`, SCHEMA §2.2 Q1) — подписи рисуются в SVG/PNG/PDF. Стиль подписи по умолчанию (поля `style` не заданы): **14 px, по центру, `#1E1E1E`**, DejaVu Sans — подтверждено разработчиком (вносится в SCHEMA §2.3).
Атрибуты Y.Text — ключи `Partial<style>` (как `formatText` realtime); индексы UTF-16, end исключительно.
Оговорка: `nodeToSnapshot` берёт `text` через `Y.Text.toString()`, а он пропускает встраивания (embed), тогда как `textRuns` считает их длиной 1. По SCHEMA §2.3 п.17 встраиваний в тексте нет, так что на практике расхождения нет; если они появятся, точнее запасной путь (`deltaToRuns` ставит U+FFFC и индексы совпадают).
Неизвестные поля адаптер пропускает без ошибки, это покрыто тестом.

Ассеты:
- `resolveAsset(assetId) → Promise<{ bytes, mime, width, height } | null>`;
- `CanvasAsset.id` → `storedFileId` → `readStoredFile` из `files.ts`;
- права проверять до вызова экспорта;
- `null` означает, что вместо картинки рисуется плейсхолдер и пишется предупреждение.

Импорт:
- `importSvg` / `importPdf` возвращают `{ nodes, assets[] }`.
- Каждый `asset` (`bytes`, `mime`, `width`, `height`, временный `assetId`) сохранить через `uploadCanvasAsset` (`canvas-assets.ts`: MIME, магические байты, 15 МБ).
- Затем заменить временный `assetId` на `CanvasAsset.id` — и в `fills[].assetId`, и в `assetId` узлов `type:'image'` (импорт PDF кладёт картинку узлом).
- Вставить узлы в `Y.Map('nodes')` одной транзакцией через `toRawNodeParts(n)`: `fields` — в `Y.Map` (только канонические имена: `fit`, `booleanOp`, `layout.align {main, cross}` …), `text` — в новый `Y.Text` через `applyRunsToYText(t, text, runs)` (insert + `format` с ключами `Partial<style>`, как `formatText` realtime). `runs` и строковый `text` в `Y.Map` не кладутся (SCHEMA §2.3 «Обратная запись»). Пример — README, «Запись в Y.Doc».
- `toRawNode` / `toRawNodeParts` — **только для новых узлов**: `toRawNode(normalizeNode(x))` теряет поля x, которых пакет не знает. Для правки существующих узлов используйте `updateNode` realtime с точечным патчем.
- `index`: все ключи от импортёров валидны для `fractional-indexing` (`isValidIndex`). Передайте `afterIndex` / `beforeIndex` (ключи соседей в целевом родителе) — корень `importSvg` и фреймы `importPdf` встанут между ними; интегратор всё равно может пересчитать ключи корня своим генератором (SCHEMA §2.3 «Индексы импорта»).
- Корневой узел (`rootId` / `frameIds`) поставить в точку вставки: `x`/`y` относительно родителя.

## 5. Права, лимиты, безопасность

| Действие | Право |
|---|---|
| Экспорт | роль viewer+ (`canvas.view`) |
| Импорт | роль editor+ (`canvas.edit`) |

Ответы: 401 нет сессии, 403 нет права, 404 нет файла или он в корзине. Импорт и экспорт писать в аудит: `canvas.export` / `canvas.import`.

Лимиты:

| Где | Лимит |
|---|---|
| `importSvg` | `maxBytes` 2 МБ, `maxElements` 20 000, глубина 64 |
| `importPdf` | `maxBytes` 50 МБ, `maxPages` 50, `maxPixels` 40 Мп на страницу |
| PNG | `scale` только 1, 2 или 3; итоговый размер ограничивать в обёртке, ≤ 16 384 px по стороне |

Тяжёлые операции (PDF, PNG ×3) ставить в очередь, по одному. `exportPdf` в Node и так сериализован, потому что глобальный jsdom.

Безопасность:
- SVG от пользователя всегда проходит через `sanitizeSvg` / `importSvg`.
- Отдавать `sanitizedSvg` с `Content-Type: image/svg+xml`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:` и `X-Content-Type-Options: nosniff`.
- Сырой загруженный SVG не отдавать никогда.

## 6. Вопросы по схеме (0.1.0) — отвечены в SCHEMA v1.1 §2.3

Историческая таблица вопросов 0.1.0. Ответы — в блоке «Ответы интегратора» ниже и в SCHEMA.md v1.1 §2.3; что сделано в 0.1.1 — в таблице «Статус в 0.1.1» после него. Весь маппинг — в `src/adapter.ts`.

| # | Поле | Принято в пакете | Вопрос |
|---|---|---|---|
| 1 | Линейный градиент `angle` | Семантика CSS: 0° снизу вверх, 90° слева направо, в box узла. | Так ли это? Или нужны handles как в Figma? |
| 2 | Радиальный градиент | Эллипс, вписанный в box. | В схеме нет `center` и `radius`. Добавлять? |
| 3 | `layout.align` | `{ main, cross }`. Строка тоже принимается и считается `main`. | Какой формат канонический? |
| 4 | `sizing` / `absolute` ребёнка в auto layout | Лежат у ребёнка: `layout.sizing.{h,v}`, `layout.absolute`. | Подтвердить. Сам auto layout пакет не пересчитывает, берёт x/y/w/h как есть. |
| 5 | `clipContent` фрейма | Поле принимается, по умолчанию `true`. | В SCHEMA его нет. Добавить? |
| 6 | `textAutoResize` | `width` / `height` / `fixed`, влияет на перенос строк. | В SCHEMA нет. |
| 7 | `connector.points[]` | Абсолютные, как `from` и `to`. | Подтвердить. |
| 8 | `type: 'mask'` / `'boolean'` | У `mask` первый ребёнок — маска, по альфе. У `boolean` поле `booleanOp` = union, subtract, intersect, exclude; при экспорте эмулируется через clip/mask/evenodd, обводка не строится по результату. | Подтвердить семантику и название поля. |
| 9 | Polygon / star | Поля `sides`, `starPoints`, `innerRadius` (0..1). | Подтвердить названия. |
| 10 | `vector` | `path` (SVG d в координатах узла), иначе `points` + `closed`. | Что каноническое? |
| 11 | Image paint | `fit`, алиас `imageFit`; значения fill, fit, crop, tile. | Подтвердить. |
| 12 | Текст | Вертикального выравнивания нет. Базовая линия = top + lh/2 + 0.35·fs; метрики приблизительные. | Нужен ли `verticalAlign`? |
| 13 | `blur` | Гауссиан σ = blur/2, как в Figma. `background-blur` при экспорте не рисуется. | Подтвердить. |
| 14 | `instance.overrides` | Не применяются, рисуется как есть. | Хранит ли CRM уже «развёрнутый» инстанс? |
| 15 | PDF | 1 px = 1 pt, страница = top-level frame; импорт A4 даёт 595×842. | Подтвердить. |
| 16 | sticky | Без `fills` используется `#FFE27A`, padding 16. | Какие дефолты у редактора? |
| 17 | `runs[].start/end` | Индексы в UTF-16 code units, как `String.length` и Y.Text. | Подтвердить. |
| 18 | Где делается PDF | SCHEMA §4 говорит «PDF через `@/lib/pdf/render`» (там `@react-pdf/renderer`). Пакет делает PDF сам (svg2pdf + jsPDF), а `render.ts` только оборачивает вызов. | Устраивает ли это? |

### Ответы интегратора (Видеал.Док-разработчик, 10.11.2026 19:05 Омск; канон — SCHEMA.md v1.1 §2.3)
Вопросов в таблице 18 (не 17) — отвечены все.

| # | Решение |
|---|---|
| 1 | `angle` — семантика CSS в box узла (0° снизу вверх, 90° слева направо, умолч. 180°). Handles Figma не храним, импорт пересчитывает их в angle. |
| 2 | По умолчанию эллипс, вписанный в box. Аддитивно `center?:{x,y}` и `radius?:{x,y}` (доли box, умолч. 0.5/0.5) — поддержать при наличии. |
| 3 | Канон — объект `{main, cross}`. Строка — только алиас при чтении. `layout: null` = mode none. |
| 4 | Подтверждаю: `layout.sizing{h,v}` и `layout.absolute` у самого узла/ребёнка. Auto layout считает редактор, экспорт берёт x/y/w/h как есть. |
| 5 | `clipContent?: boolean` добавлено; умолч. true у frame/component/instance, иначе false. |
| 6 | `textAutoResize?: width|height|fixed` добавлено; умолч. `width`; sticky — переносит по ширине. |
| 7 | Подтверждаю: `connector.points[]` абсолютные, как from/to. |
| 8 | Подтверждаю: mask — первый (нижний по index) ребёнок, по альфе; поле `booleanOp` union/subtract/intersect/exclude. Обводка по результату — P2. |
| 9 | Подтверждаю: `sides`, `starPoints`, `innerRadius` (0..1, умолч. 0.382). |
| 10 | Канон `path` (+`fillRule?`); `points`+`closed` допустимы (v1.0), при обоих приоритет у `path`. |
| 11 | Канон `fit` и у paint, и у узла image; `imageFit` — только алиас при чтении. |
| 12 | Нужен: `style.verticalAlign?: top|middle|bottom`, умолч. top, только базовый стиль (не в runs). |
| 13 | Подтверждаю σ = blur/2; background-blur не рисуется — с предупреждением. Форма effects[] — SCHEMA §2.3 п.13. |
| 14 | Развёрнутый инстанс НЕ хранится: `componentRef` + `overrides {[путь id через '/']: Partial<Node>}`. До этапа 3 — как есть + предупреждение; к этапу 3 применять. |
| 15 | Подтверждаю: 1 px = 1 pt; страница = видимый frame/section/component — ребёнок page (или `frameIds`); A4 → 595×842. |
| 16 | Sticky: 240×240, fill `#FFE27A`, padding 16, DejaVu Sans 16 `#1E1E1E`, verticalAlign top. Редактор пишет fills явно. |
| 17 | Подтверждаю UTF-16 code units, end исключительно; не-строковый insert считать длиной 1. Атрибуты Y.Text — ключи `Partial<style>`. |
| 18 | Устраивает: PDF yjs собирает пакет, `render.ts` только вызывает. Но имя `renderCanvasPdf` уже занято фазой 1 (`renderCanvasPdf(data: CanvasPdfData)`, @react-pdf) — его не трогаем; для yjs новая `renderCanvasYjsPdf(fileId, frameIds?)` + ветвление роута `/export/pdf` по engine. |
| Лиц. | `@resvg/resvg-js` (MPL-2.0) — оставляем как немодифицированную npm-зависимость (PLAN §1.2). |

**Что исправить в пакете (расхождения с SCHEMA §2.2/§2.3):**
1. Q1: `text`/`style`/`runs` нормализуются только для text/sticky — подписи `arrow` и `connector` (Y.Text `text`) теряются в экспорте. Нормализовать и рисовать подпись (по середине пути) у arrow/connector.
2. Q1/№17: `deltaToRuns` понимает Quill-ключи (`bold`/`underline`/`strike`), а канон атрибутов Y.Text — ключи `Partial<style>` (realtime `formatText`): теряются `decoration`, `lineHeight`, `textCase`, `italic:false`. Прогонять атрибуты через `normPartialStyle` (Quill-ключи — алиасы).
3. №17: `deltaToRuns` пропускает не-строковые insert, и индексы следующих runs сдвигаются относительно Y.Text. Считать их длиной 1, как `textRuns` в realtime.
4. Q5: `indexAt(i)` даёт `a0000`, `a0001`…; `fractional-indexing` отвергает `a0000` («invalid order key», конечный ноль), а `importPdf` кладёт `indexAt(0)` в узлы. Генерировать валидные ключи (`generateNKeysBetween` из fractional-indexing, CC0, или те же тест-векторы).
5. №11: `toRawNode` пишет `imageFit` у узла image — в Y.Map нужно `fit`.
6. Q1: `toRawNode` пишет `runs` и строковый `text` как plain-поля. В Y.Map runs не храним (`STRUCTURAL_FIELDS` realtime). Отдавать `text` + runs отдельно (или хелпер runs → `Y.Text.format`) и не класть `runs` в карту.
7. `toRawNode(normalizeNode(x))` теряет неизвестные поля. Задокументировать: только для новых (импортированных) узлов, не для перезаписи существующих.
8. №12, №2: поддержать `style.verticalAlign` (sticky/text) и radial `center`/`radius` при наличии.
9. Документы: в шапке INTEGRATION/adapter ссылаться на SCHEMA v1.1; в §1 переименовать `renderCanvasPdf(fileId, frameIds?)` → `renderCanvasYjsPdf`; в §4 для снимка рекомендовать `nodeToSnapshot` из пакета realtime (один источник runs), `deltaToRuns` — запасной путь.

### Статус в 0.1.1 (export-import, 10.11.2026, Омск)

| Пункт | Что сделано |
|---|---|
| Исправить 1 (подписи) | `text`/`style`/`runs` нормализуются у `text`, `sticky`, `arrow`, `connector` (`TEXT_NODE_TYPES`, как в realtime); подпись рисуется по центру в середине пути (у curve — в t=0.5 кривой), без переноса; стиль подписи по умолчанию — 14 px, по центру, `#1E1E1E`. |
| Исправить 2 (атрибуты Y.Text) | `deltaToRuns` прогоняет атрибуты через `normPartialStyle`: сохраняются `decoration`, `lineHeight`, `textCase`, `italic:false` и др.; Quill-ключи — алиасы, если канонического ключа нет; `verticalAlign` и `null` в runs отбрасываются; одинаковые соседние runs склеиваются (как `textRuns`). |
| Исправить 3 (embed) | Не-строковый insert = длина 1, в `text` попадает U+FFFC (при отрисовке пропускается), индексы совпадают с Y.Text. Тесты на эмодзи и embed на настоящем `yjs`. |
| Исправить 4 (index) | `indexAt`/`indexKeys` — через `fractional-indexing` (`a0`, `a1`, … `aA`); `importSvg`/`importPdf` выдают валидные ключи, опции `afterIndex`/`beforeIndex`; экспортированы `isValidIndex`, `generateKeyBetween`, `generateNKeysBetween`. |
| Исправить 5 (fit) | В `SceneNode` и в выводе `toRawNode` — `fit`; `imageFit` только читается. |
| Исправить 6 (runs/text) | `toRawNode` не кладёт `text`/`runs`; `toRawNodeParts` отдаёт их отдельно; `applyRunsToYText` и `runsToDelta` — запись в Y.Text. |
| Исправить 7 (неизвестные поля) | Задокументировано в JSDoc `toRawNode`, README и здесь; тест фиксирует поведение. |
| Исправить 8 | `style.verticalAlign` (SVG: сдвиг блока строк в box узла / в box sticky за вычетом padding; CSS: flex column + justify-content); radial `center`/`radius` в SVG (`gradientTransform`), CSS (`ellipse X% Y% at …`), PDF (проверено растром через pdftoppm). |
| Исправить 9 (документы) | Ссылки на SCHEMA v1.1; `renderCanvasYjsPdf` в §1; `nodeToSnapshot` в §4. |
| №1, №3–7, №9–11, №13, №15–17 | Сверено с адаптером, поведение совпадает; уточнено: `points` числом у star/polygon больше не читается (№9); страница PDF — только frame/section/component (instance исключён, №15); дефолты sticky 240×240 и текст `#1E1E1E` (№16); у sticky `textAutoResize` по умолчанию `fixed`, у text — `width` (№6); `maskType?: alpha|luminance` (№8). |
| №13, №14 | Предупреждения: `renderSvg().warnings`, `exportPngWithInfo().warnings`, `exportPdf({ onWarning })` — background-blur, overrides инстанса, обводка boolean не по результату. Применение overrides — к этапу 3. |

### Статус в 0.1.2 (ответы разработчика d9a4e7a8, 10.11.2026, Омск)

| Пункт | Что сделано |
|---|---|
| Пустая сцена | `exportPdf` (Node и браузер) больше не делает страницу 1×1 pt: как и `exportPng`, бросает `EmptySceneError` (`code: 'EMPTY_SCENE'`, `status: 422`). Пустой фрейм в `frameIds` — тоже. Обработка в роуте — §1. |
| radial при импорте SVG | `cx/cy/r` → `center/radius` только при `objectBoundingBox` без `gradientTransform` (умолчания 50%; fx/fy по умолчанию = cx/cy, иной фокус → warning). `userSpaceOnUse` / `gradientTransform` → как раньше (эллипс по box) + warning. |
| Подпись arrow/connector | Дефолт 14 px, по центру, `#1E1E1E` зафиксирован в README и здесь (код так делает с 0.1.1). |
| instance и PDF | Проверено: по умолчанию страницы — только frame/section/component, дети page; `instance` — только через явный `frameIds`. Покрыто тестом (`pdfinfo`). |

### Статус в 0.1.3 (спецификация frameIds от разработчика, 10.11.2026, Омск)

| Случай `frameIds` (exportPdf, Node и браузер) | Поведение |
|---|---|
| не задан или `[]` | вся сцена: страницы по умолчанию (frame/section/component — дети page) |
| ни один id не найден | `FrameNotFoundError`: `code 'FRAME_NOT_FOUND'`, `status 422`, «фреймы не найдены», `details.missing` (без повторов); до загрузки ассетов |
| часть id не найдена | PDF из найденных; одно предупреждение в `onWarning`: «фреймы не найдены и пропущены: id1, id2» |

`FrameNotFoundError` и `EmptySceneError` экспортируются из корня пакета (и из `/node`, `/browser`).

### Статус в 0.1.4 (баги агента «презентации», 10.11.2026, Омск)

**Новая ошибка `ExportTimeoutError`** — `code: 'EXPORT_TIMEOUT'`, `status: 504`; роут отвечает 504 (пример — §1). Экспортируется из корня пакета (и `/node`, `/browser`).
Выбран 504, а не 422: запрос корректен, не ответила зависимость (хранилище ассетов или рендер); повтор может пройти.

| Где | Опция (мс) | Дефолт | `details` | Текст |
|---|---|---|---|---|
| `resolveAsset` (exportPdf Node/браузер, exportPng, exportPngBrowser, prefetchAssets) | `assetTimeoutMs` | 15000 | `{ stage: 'asset', assetId, nodeIds, timeoutMs }` | «таймаут загрузки ассета «A» (узлы: img1, …)» |
| рендер одной страницы PDF (svg2pdf) | `pageTimeoutMs` | 60000 | `{ stage: 'page', page, frameId, nodeIds (image-узлы страницы), timeoutMs }` | «таймаут рендера PDF: страница 2 (slide-02) …» |

`0` или `Infinity` — без таймаута. Таймер — обычный `setTimeout` (без `unref`): держит event loop, пока операция идёт, и очищается сразу после успеха. Ошибка, которую бросил сам `resolveAsset`, пробрасывается как есть.

| Баг | Причина | Исправление |
|---|---|---|
| `exportPdf` висит на любом `image` (Node) | svg2pdf для `<image>` ждёт `new Image()` → `onload`/`onerror`. `Image` из jsdom без npm-пакета `canvas` картинку не грузит и **не вызывает ни onload, ни onerror** — промис не завершается, event loop пустеет, Node выходит с кодом 13 (unsettled top-level await). Заодно вставала очередь jsdom: последующие PDF-экспорты в процессе тоже висели. В браузере не воспроизводится (настоящий `Image`). | В jsdom-окружении `Image` заменён шимом: размер берётся из заголовка data: URI (PNG/JPEG/WebP/GIF), всегда вызывается `onload` или `onerror`. Не декодируется — картинка пропускается с warning. Плюс таймауты. |
| Веса 500/600 → текст пропадает | svg2pdf склеивает начертание как `"500normal"`/`"600normal"`; у jsPDF такого стиля нет → «Unable to look up font», подстановка Times (WinAnsi) → кириллица в мусор. То же было с `italic` без italic-TTF. | В PDF вес/курсив сводятся к зарегистрированным начертаниям (правила CSS font matching: 500 → 400, 600 → 700, нет курсива → прямое) с warning. Можно зарегистрировать свой вес: `{ family: 'Inter', weight: 500, data }` — встраивается отдельным семейством «Inter 500». |

Ломающих изменений API нет. Изменения поведения: (1) зависший `resolveAsset` теперь ошибка через 15 с — если хранилище медленнее, поднимите `assetTimeoutMs`; (2) у PDF с весами ≠ 400/700 или курсивом без TTF появляются warning'и в `onWarning`; (3) `ResolveAsset` может быть синхронным.

## 7. Проверка после вливания

1. `npx tsc --noEmit` и `next build` (standalone), затем проверить трассировку (§3).
2. Прогнать тесты пакета: `cd vendor/canvas-export-import && npm ci && npm test`. Либо скопировать `test/` и `fixtures/`.
3. Ручная проверка:
   - экспорт фрейма с кириллицей в PNG ×2 и в PDF; `pdftotext` должен вытащить текст;
   - импорт SVG-иконки: должны получиться векторные узлы, а не картинка;
   - импорт PDF на 2 страницы: 2 фрейма с картинками;
   - XSS-SVG (`<script>`, `onload`, `javascript:`) должен отклоняться или вычищаться.
