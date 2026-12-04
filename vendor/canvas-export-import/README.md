# @videal-doc/canvas-export-import

Модуль экспорта/импорта и Inspect для раздела **«Холст»** CRM Видеал.Док (engine = `yjs`, этапы 2 и 6 PLAN.md).
Самостоятельный TypeScript-пакет: без сети, CDN и телеметрии; к диску/БД CRM не обращается (ассеты и шрифты передаются колбэками/байтами).

| Что | Функция | Где работает |
|---|---|---|
| Экспорт SVG | `sceneToSvg`, `renderSvg`, `nodeToSvgSnippet` | везде |
| Экспорт PNG | `exportPng`, `exportPngWithInfo`, `svgToPng` (resvg) | Node (сервер) |
| Экспорт PNG на клиенте | `exportPngBrowser` (SVG → `<canvas>`) | браузер |
| Экспорт PDF (многостраничный) | `exportPdf` (svg2pdf.js + jsPDF) | Node (jsdom) и браузер |
| Санитайзер SVG | `sanitizeSvg` | везде |
| Импорт SVG | `importSvg` | везде |
| Импорт PDF (страница → фрейм с растром) | `importPdf` (pdfjs-dist) | Node (@napi-rs/canvas) и браузер |
| Inspect | `nodeToCss`, `colorFormats`, `distanceBetween`, `nodeToSvgSnippet` | везде |

Схема документа — **SCHEMA.md v1.1 (§2, §2.1, §2.2, §2.3)**; при расхождении с брифом приоритет у SCHEMA.md. Версия пакета — **0.1.4** (изменения — `CHANGELOG.md`).

## Установка

Требования: Node ≥ 22.13 (проверено на 24.22), Linux x64 glibc (нативные `@resvg/resvg-js`, `@napi-rs/canvas` ставятся как optional-зависимости под платформу).

```bash
cd modules/export-import
npm ci
npm run check      # typecheck + тесты + сборка dist + смоук собранного пакета
```

Точки входа (`package.json#exports`):

| Импорт | Содержимое |
|---|---|
| `@videal-doc/canvas-export-import` | изоморфное ядро: SVG-экспорт, импорт SVG, санитайзер, Inspect, адаптер, `importPdfWith` (рендерер инжектируется), без нативных модулей и DOM |
| `@videal-doc/canvas-export-import/node` | ядро + `exportPng`, `exportPdf` (jsdom), `importPdf` (pdfjs + @napi-rs/canvas) |
| `@videal-doc/canvas-export-import/browser` | ядро + `exportPdf` (DOM браузера), `exportPngBrowser`, `importPdf` (pdfjs + `<canvas>`) |

## Зависимости и лицензии

| Пакет | Лицензия | Зачем |
|---|---|---|
| `@resvg/resvg-js` 2.6.2 | MPL-2.0 — **принято** (SCHEMA v1.1 §2.3, SEO): немодифицированная npm-зависимость, исходники не правим и не вендорим | SVG → PNG на сервере |
| `jspdf` 4.2.1 | MIT | PDF |
| `svg2pdf.js` 2.9.0 | MIT | SVG → PDF |
| `jsdom` 31 | MIT | DOM для svg2pdf в Node |
| `pdfjs-dist` >=4.10.38 <7 (тесты: 6.5 и 4.10.38 как в CRM) | Apache-2.0 | разбор/рендер PDF при импорте |
| `@napi-rs/canvas` 1.1 | MIT | растр страниц PDF, измерение текста |
| `fractional-indexing` 4.0 | CC0-1.0 (допущено SCHEMA §2.2 Q5) | валидные ключи `index` у импортированных узлов |
| dev: `typescript` (Apache-2.0), `vitest` (MIT), `pixelmatch` (ISC), `pngjs` (MIT), `yjs` (MIT, только тесты Y.Text), `@types/*` (MIT) | | тесты/сборка |

Полный разбор (включая транзитивные) — `LICENSES.md`. `npm audit --omit=dev`: 0 уязвимостей.

## Схема узлов и адаптер

Типы — `src/types.ts` (`SceneNode`, `Paint`, `Stroke`, `Effect`, `Layout`, `TextStyle`, …).
**Весь маппинг «снимок Y.Doc → типы пакета» — в одном файле `src/adapter.ts`** (`normalizeNode`, `normalizeDoc`). Если схема в CRM меняется — правится только он (+ `test/adapter.test.ts`).

Документ на входе — снимок узлов: либо `{ nodes: Record<id, Node> }`, либо сразу `Record<id, Node>`. Узел — результат `nodeToSnapshot` из modules/realtime (`text` строкой + `runs`) или `Y.Map.toJSON()` с полем `text`, в котором лежит сам `Y.Text` либо его `toDelta()` — адаптер прочитает форматирование сам.

Ключевое (SCHEMA §2.1, §2.3):
- `x, y` — относительно родителя (у page — начало холста); `w, h` — без учёта поворота; `rotation` — градусы, по часовой, вокруг центра; `opacity` 0..1.
- Порядок детей: `parentId` + `index` (fractional, сравнение строк по кодовым единицам, не `localeCompare`). Первый — нижний.
- `fills[]` снизу вверх: `solid {color '#RRGGBB', opacity?, visible?}` | `linear|radial {stops[{offset 0..1, color, opacity?}], angle, opacity?, visible?}` | `image {assetId, fit fill|fit|crop|tile}`.
  `angle` — **в семантике CSS** `linear-gradient(<angle>)` в box узла: 0° — снизу вверх, 90° — слева направо, 180° — сверху вниз (умолчание).
  radial: по умолчанию эллипс, вписанный в box (`closest-side`); `center?: {x, y}` и `radius?: {x, y}` — доли box (умолч. 0.5/0.5).
- `strokes[]`: `{color, opacity?, width, align inside|center|outside, dash?, cap?, join?, visible?}`.
- `effects[]`: `drop-shadow | inner-shadow | layer-blur | background-blur` `{x, y, blur, spread, color, opacity?}`; blur = «радиус Figma», σ = blur/2.
- text (типы `text`, `sticky`, а также **подписи `arrow` и `connector`** — тот же Y.Text `text`): `text: string` + `style {fontFamily, fontSize, fontWeight, italic, lineHeight px|'auto', letterSpacing px, align, color, decoration?, textCase?, verticalAlign? top|middle|bottom}` + `runs?[{start, end (искл.), style: Partial}]`. **Цвет текста — `style.color`, не fills.** `verticalAlign` — только в базовом стиле, не в runs.
  Индексы runs — UTF-16 code units (как `String.length` и Y.Text). Атрибуты Y.Text — ключи `Partial<style>` (как `formatText` в realtime); Quill-ключи `bold/underline/strike` — только алиасы при чтении. `deltaToRuns(ytext.toDelta())`: не-строковый insert (embed) имеет длину 1 и попадает в `text` как U+FFFC (при отрисовке пропускается).
  `textAutoResize`: у text по умолчанию `width` (без переноса), у sticky — `fixed` (перенос по ширине). Подпись стрелки/коннектора рисуется в середине пути, без переноса; стиль подписи по умолчанию (если в `style` не задано) — **14 px, `align: center`, `#1E1E1E`**, DejaVu Sans (подтверждено разработчиком, вносится в SCHEMA §2.3).
- sticky: дефолты редактора — 240×240, `#FFE27A` (только если `fills` нет), padding 16, DejaVu Sans 16 `#1E1E1E`.
- image: `assetId` + `fit` (канон; `imageFit` — только алиас при чтении); байты — через `resolveAsset(assetId) => Promise<{bytes, mime, width, height}>`.
- line/arrow/vector: `points[{x,y}]` относительно узла; vector — канон `path` (SVG d в координатах узла) + `fillRule?`; `points` + `closed?` допустимы, при обоих приоритет у `path`. arrow/connector: `startHead/endHead none|arrow|triangle|dot`.
- connector: `from/to {nodeId?, point{x,y} — абсолютные координаты холста, side?}` + `points[]` (**тоже абсолютные**) + `routing straight|elbow|curve`. При живом `nodeId` конец берётся с рамки узла (сторона `auto` — к другому концу). x/y/w/h коннектора для пути не используются.
- layout: канон `align: {main, cross}`; строка — алиас при чтении; `layout: null` = `mode: 'none'`. `sizing{h,v}` и `absolute` — у самого узла; auto layout считает редактор.
- `clipContent?`: по умолчанию true у frame/component/instance, false у остальных (section/group не обрезают).
- mask: первый (нижний по `index`) ребёнок — маска, `maskType?: alpha|luminance` (умолч. alpha). boolean: `booleanOp` union|subtract|intersect|exclude, операнды — дети по `index`.
- polygon `sides` (≥3, умолч. 3); star `starPoints` (≥3, умолч. 5), `innerRadius` 0..1 (умолч. 0.382). `points` числом не читается.
- Неизвестные поля пропускаются без ошибки (есть тест).

### Запись в Y.Doc (только новые узлы)

```ts
import { toRawNodeParts, applyRunsToYText, isValidIndex } from '@videal-doc/canvas-export-import';
const { nodes } = importSvg(svg, { parentId: pageId, afterIndex: lastSiblingIndex });
ydoc.transact(() => {
  for (const n of Object.values(nodes)) {
    const { fields, text } = toRawNodeParts(n);      // fields — канонические имена (fit, booleanOp…), без text/runs
    const y = new Y.Map(); for (const [k, v] of Object.entries(fields)) y.set(k, v);
    if (text) { const t = new Y.Text(); y.set('text', t); applyRunsToYText(t, text.text, text.runs); } // insert + format(Partial<style>)
    nodesMap.set(n.id, y);
  }
});
```
- `toRawNode(n)` = `toRawNodeParts(n).fields`; `runsToDelta(text, runs)` — то же самое для `ytext.applyDelta()`.
- **`toRawNode(normalizeNode(x))` теряет поля x, которых пакет не знает** (нормализация их отбрасывает). Поэтому `toRawNode`/`toRawNodeParts` — только для **новых** узлов (импорт, `createNode`), не для перезаписи существующих узлов документа.
- Ключи `index` от импортёров валидны для `fractional-indexing` (`a0`, `a1`, … `aA`; проверка — `isValidIndex`); корень ставится между `afterIndex` и `beforeIndex`, если они переданы.

## API с примерами

### SVG

```ts
import { sceneToSvg, prefetchAssets } from '@videal-doc/canvas-export-import';

const assetResolver = await prefetchAssets(doc, resolveAsset);   // async → sync, data: URI (только png/jpeg/webp/gif)
const svg = sceneToSvg(doc, {
  rootId: 'frame-1',              // или nodeIds: [...] (выделение), или ничего — первая страница
  background: '#FFFFFF',          // по умолчанию прозрачно
  assetResolver,
  fontResolver: (family) => `'${family}', 'DejaVu Sans'`,
  padding: 0, idPrefix: 'vd-',
});
```
Что поддерживается: вложенные трансформы и `rotation` вокруг центра; clip у frame (с учётом `cornerRadius`); `cornerRadius[4]` (разные углы → path с дугами); несколько заливок, linear/radial-градиенты, image-заливки (pattern, tile); обводки inside/center/outside (rect/ellipse — смещённым контуром, прочее — clip/mask), пунктир/концы/стыки; тени (drop/inner, spread) и layer blur через SVG filters; `mix-blend-mode`; opacity; скрытые узлы не рисуются; текст — `<text>`/`<tspan>` с экранированием XML (кириллица как есть), runs, `textCase`, подчёркивание, многострочность (`\n`), перенос по ширине при `measureText`; polygon/star; arrow-головы; connector (straight/elbow/curve); boolean (union/subtract/intersect/exclude — средствами SVG, без пересчёта геометрии); mask (первый ребёнок — маска; простая форма → clipPath); instance без детей рисует детей компонента; подписи arrow/connector; `verticalAlign`; radial `center/radius`. `renderSvg(...).warnings` (и `exportPngWithInfo().warnings`, `exportPdf({ onWarning })`) сообщает, что не нарисовано: background-blur, overrides инстансов, обводка boolean не по результату.

### PNG (сервер)

```ts
import { exportPng, exportPngWithInfo } from '@videal-doc/canvas-export-import/node';

const png = await exportPng(doc, {
  rootId: 'frame-1', scale: 2,                     // 1 | 2 | 3 (допускается 0.5–8)
  resolveAsset,                                    // или assetResolver
  fontFiles: ['/srv/videal-edo/src/fonts/DejaVuSans.ttf', '/srv/videal-edo/src/fonts/DejaVuSans-Bold.ttf'],
  defaultFontFamily: 'DejaVu Sans',
});                                                // Uint8Array; размер = w·scale × h·scale
```
По умолчанию `fontFiles` — DejaVu Sans/Bold из `/usr/share/fonts`, системные шрифты не грузятся (детерминированно).

### PDF

```ts
// сервер
import { exportPdf } from '@videal-doc/canvas-export-import/node';
const pdf = await exportPdf(doc, { frameIds: ['f1', 'f2'], resolveAsset });   // по умолчанию: видимые frame/section/component — дети page
// fonts по умолчанию — DejaVu Sans normal+bold; свои: fonts: [{ family: 'Inter', data: ttfBytes, style: 'normal' }, { family: 'Inter', data: medium, weight: 500 }]

// клиент
import { exportPdf } from '@videal-doc/canvas-export-import/browser';
const ttf = new Uint8Array(await (await fetch('/fonts/DejaVuSans.ttf')).arrayBuffer());
const pdf = await exportPdf(doc, { fonts: [{ family: 'DejaVu Sans', data: ttf }] });
```
Одна страница на фрейм, 1 px макета = 1 pt (как Figma). Страницы по умолчанию — видимые `frame`/`section`/`component`, прямые дети page; **`instance` страницей не становится** — только если передан явно в `frameIds` (тогда страница = его рамка). Текст — текстом (TTF встраивается, Identity-H + ToUnicode → `pdftotext` извлекает кириллицу). Семейства, которых нет в `fonts`, рисуются первым шрифтом.

**Пустая сцена.** Если экспортировать нечего (нет видимых узлов или их рамка w/h ≤ 0), `exportPng`, `exportPngWithInfo`, `svgToPng` (SVG нулевого размера), `exportPngBrowser` и `exportPdf` (Node и браузер; в т.ч. пустой фрейм из `frameIds`) бросают **одну и ту же** ошибку `EmptySceneError` (`code: 'EMPTY_SCENE'`, `status: 422`, сообщение начинается с «пустая сцена»). CRM отвечает 422. `sceneToSvg`/`renderSvg` не бросают — у результата `renderSvg` есть флаг `empty`.

**Веса и курсив в PDF (0.1.4).** jsPDF знает только normal/bold/italic/bolditalic. Если для веса/курсива узла нет своего TTF, берётся ближайшее зарегистрированное начертание по правилам CSS font matching (≤ 500 → сначала 400, ≥ 600 → сначала 700; нет курсива → прямое) и шлётся warning в `onWarning`: «шрифт «Inter» 500 не зарегистрирован для PDF — использован 400». Текст не пропадает и не уходит в Times. Свой промежуточный вес: `{ family: 'Inter', weight: 500, data }` (встраивается как семейство «Inter 500»).

**Таймауты (0.1.4).** `assetTimeoutMs` (деф. 15000) — на каждый вызов `resolveAsset` (sync или async), `pageTimeoutMs` (деф. 60000) — на рендер страницы PDF. Превышение → `ExportTimeoutError` (`code: 'EXPORT_TIMEOUT'`, `status: 504`, `details: { stage: 'asset' | 'page', assetId?, nodeIds?, page?, frameId?, timeoutMs }`), в тексте — ассет и узлы или страница. `0` — без таймаута.

**`frameIds`** (`exportPdf`, Node и браузер): не задан или `[]` — вся сцена (страницы по умолчанию). Ни один id не найден — `FrameNotFoundError` (`code: 'FRAME_NOT_FOUND'`, `status: 422`, текст «фреймы не найдены», `details: { missing: string[] }`), бросается до загрузки ассетов. Не найдена только часть — PDF из найденных, недостающие id — в предупреждении через `onWarning` («фреймы не найдены и пропущены: …»).

### Импорт SVG

```ts
import { importSvg } from '@videal-doc/canvas-export-import';
const { nodes, rootId, assets, warnings, sanitizedSvg } = importSvg(svgText, { parentId: pageId, x: 100, y: 100 });
// nodes — SceneNode в схеме; assets — встроенные data:-картинки (сохранить через files.ts, подменить assetId)
```
Санитайзер → разбор: `rect/circle/ellipse/line/polyline/polygon/path/text/tspan/g/image/use/symbol/svg`. Transform-матрицы применяются: path/polyline/polygon/фигуры с перекосом → `vector` с пересчитанным `d` (дуги → кубические Безье), rect/ellipse/image/text без перекоса остаются примитивами (поворот → `rotation`). fill/stroke/opacity/fill-rule/dash/cap/join/currentColor, linear-градиенты (в т.ч. userSpaceOnUse, gradientTransform, href-наследование; пересчёт в CSS-угол), radial: `cx/cy/r` переносятся в `center/radius` только в простом случае — `gradientUnits="objectBoundingBox"` (по умолчанию) без `gradientTransform` (умолчания 50%; фокус `fx/fy` ≠ центру → warning); `userSpaceOnUse` или `gradientTransform` → эллипс по рамке узла + warning; `clip-path` → узел `mask`. Соседние элементы одной геометрии (заливка + обводка) склеиваются в один узел. **Иконки становятся редактируемыми vector-узлами.**

### Импорт PDF

```ts
import { importPdf } from '@videal-doc/canvas-export-import/node';
const { nodes, frameIds, assets } = await importPdf(bytes, { scale: 2, parentId: pageId, pages: [1, 2], maxPages: 50 });
// браузер: import { importPdf } from '…/browser'; importPdf(bytes, { workerSrc: '/pdf.worker.min.mjs' })
// свой рендерер: importPdfWith(renderer, bytes, opts)
```
Страница → `frame` (размер страницы в pt = px) + `image` (locked) с PNG-растром; векторный разбор не делается. Лимиты: 50 МБ, 50 страниц, 40 Мп на растр (автоуменьшение).

### Inspect

```ts
import { nodeToCss, colorFormats, distanceBetween, nodeToSvgSnippet } from '@videal-doc/canvas-export-import';
nodeToCss('btn', doc, { units: 'px' }).css;
// width: fit-content; height: fit-content; display: flex; flex-direction: row; justify-content: center;
// align-items: center; gap: 8px; padding: 12px 20px; box-sizing: border-box; border-radius: 8px;
// background: #2F6BFF; border: 1px solid #1C4FD8; overflow: hidden;
colorFormats('#2F6BFF');           // { hex, rgb, hsl, hexa, rgba, hsla, r, g, b, a, h, s, l }
distanceBetween(doc, 'a', 'b');    // { horizontal, vertical, inside: {top,right,bottom,left} | null, centerDx, centerDy }
nodeToSvgSnippet(doc, 'icon');     // SVG-код иконки
```
`nodeToCss`: auto layout → flex (`flex-direction`, `gap`, `padding`, `justify-content`/`align-items`, `flex-wrap`); hug → `fit-content`; fill по главной оси родителя → `flex: 1 1 0`, по поперечной → `align-self: stretch`; `border-radius`; `background` (solid, градиенты, картинки, несколько слоёв — верхний первым); обводка inside → `border` (+ border-box), outside → `outline`, center → `outline` + `outline-offset: -w/2`; `box-shadow` (в т.ч. inset), `filter: blur()`, `backdrop-filter`, `opacity`, `mix-blend-mode`, `transform: rotate()`; типографика (`font-*`, `line-height`, `letter-spacing`, `text-align`, `text-transform`, `text-decoration`, `white-space`). `units: 'rem'` + `remBase`.

## Ограничения (что не поддерживается или поддерживается частично)

- **Раскладка auto layout не считается** — пакет берёт уже посчитанные редактором `x/y/w/h` (движок раскладки — часть редактора). Inspect выдаёт CSS-эквивалент.
- **Blend modes**: в PNG (resvg) — `mix-blend-mode` поддержан, но не все режимы совпадают с Canvas2D/Figma бит-в-бит (hue/saturation/color/luminosity — «как получится»). **В PDF blend и SVG-фильтры игнорируются** (svg2pdf): тени и размытие в PDF не рисуются; `<mask>` в svg2pdf не поддерживается → в PDF теряются: outside/inside-обводки у произвольных векторов, boolean `subtract`, альфа-маски (простые маски-формы идут через clipPath и работают).
- **Фоновое размытие (background-blur)** — не рисуется (в CSS выдаётся `backdrop-filter`).
- Булевы операции — визуальные (SVG clip/mask/evenodd), без пересчёта геометрии (paper.js — в редакторе); `exclude` точен для 2 фигур.
- Instance: `overrides` не применяются (рисуются дети компонента как есть, с предупреждением); применение — доработка к этапу 3 (SCHEMA §2.3 п.14).
- Текст: метрики приближённые (базовая линия = top + lineHeight/2 + 0.35·fontSize); перенос строк только при `textAutoResize: 'height'|'fixed'` и наличии `measureText` (на сервере включён автоматически через @napi-rs/canvas); `verticalAlign` считается от суммарной высоты строк (приближённо); OpenType-фичи, variable-оси — нет; у подписей стрелок нет подложки и переноса; курсив требует файла italic-начертания (иначе рисуется прямым). jsPDF встраивает в PDF только использованные глифы (PDF кнопки ≈ 50 КБ), но в памяти держит TTF целиком.
- **Импорт PDF**: только растр страниц; **векторный разбор PDF не делается**.
- **.fig** — не поддерживается (формат закрыт). Путь: «Экспорт фреймов → SVG/PDF» в Figma → наш импорт (или Figma REST API — отдельная задача этапа 6).
- Импорт SVG: `<style>`/классы CSS удаляются санитайзером (цвета из классов теряются), `<mask>`, фильтры, `pattern`, маркеры, `textPath`, анимации — не импортируются (есть `warnings`); radial-градиент с `userSpaceOnUse`/`gradientTransform` — без центра/радиуса, фокус `fx/fy` не переносится; градиентная обводка → сплошной цвет первого stop; текст и картинки с перекосом теряют перекос.
- Node-PDF: svg2pdf требует глобальный DOM — на время вызова ставятся глобалы jsdom, вызовы сериализуются очередью (параллельные запросы идут по одному).
- Клиентский бандл с PDF ~1.7 МБ (jsPDF) — подключать через `dynamic import()` по кнопке.
- Нативные бинарники собраны под linux-x64-gnu; на другой платформе npm поставит соответствующий optional-пакет при `npm ci`.

## Интеграция в Next.js 16 (кратко; подробно — INTEGRATION.md)

Серверный экспорт PNG/PDF — route handler на Node runtime:

```ts
// src/app/api/canvas/[id]/export/route.ts
import 'server-only';
import { NextResponse } from 'next/server';
import { exportPng, exportPdf } from '@videal-doc/canvas-export-import/node';
import { getSession } from '@/lib/auth';
import { loadCanvasSnapshot, resolveCanvasAsset, canViewCanvas } from '@/lib/canvas/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!(await canViewCanvas(session, id))) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const url = new URL(req.url);
  const format = url.searchParams.get('format') ?? 'png';
  const frameId = url.searchParams.get('frame') ?? undefined;
  const scale = Math.min(3, Math.max(1, Number(url.searchParams.get('scale') ?? 1)));
  const doc = await loadCanvasSnapshot(id);                 // Y.Doc → { nodes: nodeToSnapshot(...) } (modules/realtime)
  const resolveAsset = (assetId: string) => resolveCanvasAsset(id, assetId);  // CanvasAsset → StoredFile → bytes
  const fontFiles = [process.cwd() + '/src/fonts/DejaVuSans.ttf', process.cwd() + '/src/fonts/DejaVuSans-Bold.ttf'];
  const body = format === 'pdf'
    ? await exportPdf(doc, { frameIds: frameId ? [frameId] : undefined, resolveAsset })
    : await exportPng(doc, { rootId: frameId, scale, resolveAsset, fontFiles });
  return new Response(body, { headers: {
    'Content-Type': format === 'pdf' ? 'application/pdf' : 'image/png',
    'Content-Disposition': `attachment; filename="canvas-${id}.${format}"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  } });
}
```

`next.config.ts`: `serverExternalPackages: ['@resvg/resvg-js', '@napi-rs/canvas', 'jsdom', 'pdfjs-dist', 'jspdf', 'svg2pdf.js']` (нативные модули и jsdom не бандлить); при `output: "standalone"` убедиться, что `.node`-бинарники и `pdfjs-dist/standard_fonts` попали в трассировку (`outputFileTracingIncludes`).

Клиентский PDF/PNG — `import('@videal-doc/canvas-export-import/browser')` внутри обработчика кнопки; шрифты — с `/fonts/*.ttf` того же origin; для импорта PDF положить `pdf.worker.min.mjs` в `public/` (без CDN).

## Безопасность SVG

- Любой внешний SVG — только через `sanitizeSvg`/`importSvg`. Белый список элементов/атрибутов; удаляются `script`, `foreignObject`, `style`, анимации (`animate/set`), `iframe/embed/object`, все `on*`; `href` — только `#id`, у `<image>` ещё `data:image/png|jpeg|webp;base64`; `url()` — только `url(#id)`; ловятся `javascript:`/`vbscript:` с сущностями и пробелами, CSS-экранирование, `expression()`, `@import`, `-moz-binding`; `DOCTYPE/ENTITY` — отказ (XXE, billion laughs); лимиты размера (2 МБ), числа элементов (20 000), глубины (64), data-URI (5 МБ).
- Санитайзер изоморфный (свой строгий XML-парсер, без DOM) — одинаково на сервере и клиенте.
- Наш `sceneToSvg` экранирует весь текст и атрибуты и не выводит ссылок, кроме data:-картинок от `resolveAsset` (MIME-allowlist).
- Хранить/отдавать SVG как файл — только санитизированный (`sanitizedSvg`), через `files.ts` (MIME + магические байты) и с заголовками из PLAN §5:
  ```
  Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'
  Content-Disposition: attachment; filename="…svg"   (или inline для превью в <img>)
  X-Content-Type-Options: nosniff
  ```
  Показывать пользовательский SVG через `<img src>` (скрипты в `<img>` не исполняются), не через `innerHTML`/`<object>`.
- Импорт PDF: `isEvalSupported: false`, без XFA, шрифты pdf.js — локальные, лимиты байт/страниц/пикселей.

## Тесты

`npm test` (vitest) — **235 тестов в 13 файлах**, все зелёные (проверено и на `pdfjs-dist` 4.10.38, как в CRM):

| Файл | Тестов | Что проверяет |
|---|---|---|
| `adapter.test.ts` | 18 | умолчания, **неизвестные поля пропускаются**, синонимы, #RRGGBBAA, paints/strokes visible/cap/join, text/style/runs (цвет из style), дельта Y.Text, points, connector, сортировка fractional index, идемпотентность |
| `util.test.ts` | 10 | разбор path (относит., S/T, дуги со слитными флагами), матрицы, цвета/HSL, экранирование XML, base64 |
| `svg-export.test.ts` | 25 | трансформы/поворот, clip фрейма, радиусы, градиенты, эффекты → filters, blend, opacity, скрытые узлы, текст (кириллица, XML-экранирование, runs, textCase, базовая линия, перенос), картинки, обводки inside/outside, стрелки, коннекторы, boolean, mask, instance, рамки выделения, циклы parentId |
| `png.test.ts` | 10 | размеры PNG ×1/×2/×3, DejaVuSans найден, кириллица растеризуется, Noto Sans через fontFiles, фон, resolveAsset, тень |
| `png-reference.test.ts` | 6 | **эталонные сцены** (`fixtures/`: кнопка с auto layout, карточка с тенью и градиентом, текст-кириллица, вложенные повёрнутые фреймы) против `fixtures/ref/*.png` (pixel diff ≤ 1%, pixelmatch+pngjs), иконка SVG: исходник vs импорт→экспорт, ручной SVG-эталон трансформаций |
| `svg-import.test.ts` | 16 | маппинг фигур, transform → пересчёт d, градиенты, use/symbol/вложенный svg, текст, картинки → assets, лимиты, **круговой тест SVG→import→export** (PNG ≤ 1%) |
| `sanitize.test.ts` | 36 | 30 XSS-векторов + XXE/billion laughs, лимиты, битый XML, сохранение безопасного |
| `pdf.test.ts` | 10 | число и размер страниц (`pdfinfo`), извлечение кириллицы (`pdftotext`), встраивание шрифта (`pdffonts`), frameIds, параллельные вызовы; импорт PDF: фреймы/растры, pages/maxPages/maxPixels, ошибки |
| `inspect.test.ts` | 10 | CSS кнопки/текста/карточки, fill→flex/stretch, обводки, rem, colorFormats, distanceBetween, SVG-сниппет |
| `v014.test.ts` | 37 | 0.1.4: image PNG 10×10 → PDF (картинка на странице через `pdftoppm`, текст через `pdftotext`); PNG/JPEG/jpg/WebP/GIF × fill/fit/crop/tile × image-узел/заливка × sync/async resolveAsset; несколько страниц и параллельные вызовы; Image-шим всегда завершает загрузку; битая картинка → warning; `ExportTimeoutError` для зависшего resolveAsset (PDF, PNG, prefetchAssets) и зависшего рендера страницы, таймер держит event loop и снимается; **чистый node-скрипт с top-level await** (`scripts/tla-check.mjs`, нет exit 13); веса 500/600 → `pdftotext` видит кириллицу, нет Times/«Unable to look up font», warning; 100–900 × курсив; свой TTF weight 500; runs со смешанными весами; `pickPdfFace` |
| `v013.test.ts` | 8 | 0.1.3: `frameIds` — все отсутствуют → `FrameNotFoundError` (code/status/details.missing, до resolveAsset, в т.ч. buildPdf), часть отсутствует → PDF из найденных (`pdfinfo`/`pdftotext`) + одно предупреждение с id, `[]` = `undefined` = вся сцена |
| `v012.test.ts` | 17 | 0.1.2: пустая сцена → `EmptySceneError` (одна ошибка для PNG и PDF, 4 вида пустых сцен, пустой фрейм в frameIds), импорт radialGradient center/radius (проценты/доли, умолчания, fx/fy, href, поворот, userSpaceOnUse и gradientTransform → warning, круговой PNG ≤ 1%), instance не страница PDF (только через frameIds, `pdfinfo`), дефолт подписи |
| `schema-v11.test.ts` | 32 | 0.1.1 / SCHEMA v1.1 §2.3 на настоящем `yjs`: подписи arrow/connector (SVG, PNG), `deltaToRuns` с ключами Partial<style> и Quill-алиасами, UTF-16 (эмодзи) и embed = 1, валидные ключи fractional-indexing (indexAt, importSvg, importPdf), `fit`, toRawNodeParts без text/runs, applyRunsToYText ⇄ deltaToRuns, verticalAlign (SVG, CSS, sticky), radial center/radius (SVG, CSS, PNG, PDF через pdftoppm), layout null/align, clipContent, textAutoResize, дефолты sticky, path над points, maskType, страницы PDF, предупреждения, angle |

Эталонные PNG обновляются `npm run fixtures:ref` — только после визуальной проверки. Артефакты прогонов (PNG/SVG/PDF, diff-картинки) — в `test-output/` (в архив не входит).
