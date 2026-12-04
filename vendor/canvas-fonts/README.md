# @videal-doc/canvas-fonts 0.1.0

Шрифты «Холста» CRM Видеал.Док хранятся у себя (без CDN): Inter, Roboto, PT Sans, PT Serif, Montserrat и DejaVu Sans как фоллбэк. В каждом есть кириллица и латиница. `woff2/` — для браузера, `ttf/` — для resvg и PDF (export-import).

## Состав (25 файлов; бюджет ≤ 12 МБ TTF и ≤ 5 МБ WOFF2)

| Семейство | Начертания (i = italic) | TTF, МБ | WOFF2, МБ |
|---|---|---|---|
| Inter 4.1 | 400 400i 500 500i 600 600i 700 700i | 3,20 | 0,89 |
| Roboto 3.016 | 400 500 700 | 0,45 | 0,20 |
| PT Sans 2.003W | 400 400i 700 700i | 1,64 | 0,48 |
| PT Serif 1.000W | 400 400i 700 700i | 1,35 | 0,38 |
| Montserrat 7.222 | 400 500 600 700 | 1,07 | 0,33 |
| DejaVu Sans 2.37 | 400 700 | 1,39 | 0,47 |
| **Итого** | 25 | **9,11** | **2,75** |

Каких начертаний нет у источника и куда они уходят (по правилам CSS font-matching; в PDF так же выбирает export-import 0.1.4):
- Roboto 600 → 700. В официальной веб-сборке Roboto 3 classic нет статического 600.
- PT Sans / PT Serif 500 и 600 → 700. ParaType выпускает только 400/700.
- Montserrat italic → прямой. Italic по ТЗ нужен только Inter и PT.

WOFF2: у Inter и Montserrat — официальные файлы автора. У остальных — `woff2.compress` из TTF без изменения данных. Это проверено обратным распаковыванием: таблицы совпадают байт в байт. По OFL-FAQ 2.2.1 такое сжатие не считается модификацией, поэтому имена (в том числе Reserved Font Names «PT Sans», «PT Serif», «ParaType») сохранены.

## Файлы

- `fonts.json` содержит:
  - `families[]`: версия, источник, дата, лицензия;
  - `fonts[]`: family, weight, style, пути ttf/woff2, sha256 и размер каждого файла, PostScript-имя, версия шрифта;
  - `totals`, `budget`, `fallback`, `phrase`.
- `fonts.css` — `@font-face` с `font-display: swap`, пути `/fonts/<Family>/<file>.woff2` (скопировать `woff2/*` в `public/fonts/`).
- `licenses/<Family>/OFL.txt` (DejaVu — `LICENSE.txt`), общий `LICENSES.md`.

## API (`index.js`, ESM + d.ts)

| Функция | Что делает |
|---|---|
| `manifest()`, `families()` | Возвращают `fonts.json` и список семейств |
| `findFamily(name)` / `resolveFamily(name)` | Находит семейство без учёта регистра и кавычек. Для неизвестного — `{family:'DejaVu Sans', fallback:true, warning}` |
| `ttfFiles({families})` | Пути TTF для resvg `fontFiles`. **DejaVu Sans идёт первым**: resvg при отсутствии семейства берёт первый шрифт базы, а у DejaVu есть кириллица |
| `pdfFonts({families})` | `[{family, style, weight, data, fileName, face}]` для `fonts` у `exportPdf` export-import **≥ 0.1.4**: по элементу на каждое настоящее начертание, промежуточные веса (500/600) — через поле `weight`. Ближайшее начертание для отсутствующих весов export-import 0.1.4 подбирает сам (`pickPdfFace`, CSS font matching) и пишет предупреждение. DejaVu Sans — первым (фоллбэк) |
| `jsPdfStyleKey(weight, italic)`, `matchFace(faces, weight, italic)` | Ключ стиля jsPDF; ближайшее начертание по CSS |
| `woff2Dir`, `cssFile`, `fontsRoot` | Абсолютные пути для копирования в `public/` |

## Сборка из источников

`npm run build` (`python3 scripts/build.py`, нужны fonttools и brotli) скачивает **только официальные релизы** с закреплёнными sha256 в кэш `.cache/`. Затем скрипт проверяет кириллицу (А–я, Ёё) и веса, раскладывает файлы и пишет `fonts.json`/`fonts.css`. Повторная сборка из кэша даёт те же файлы. Во время работы CRM сеть не нужна.

## Тесты (`npm run check`: vitest 63 + бюджет)

- `test/fonts.test.js`:
  - целостность и sha256 всех файлов, бюджет, CSS;
  - кириллица в cmap;
  - **PNG export-import (resvg)** с фразой «Съешь же ещё этих мягких французских булок» для каждого семейства и начертания: рендер побайтно совпадает с рендером, где загружен только этот файл, и отличается от фоллбэка;
  - **PDF export-import (jsPDF + svg2pdf)**: в PDF встроен нужный шрифт (PostScript-имя в распакованном `FontFile2`), а pdfjs извлекает текст, равный фразе;
  - отображение недостающих начертаний на ближайшие (Roboto 600 → 700, Montserrat italic → прямое, PT 500 → 400);
  - регрессия 0.1.3: при регистрации только 400/700 вес 500 рисуется Regular (с предупреждением), а не Times.
- `test/browser.test.js`: настоящий Chrome грузит `fonts.css` с локального сервера, `document.fonts.check` для каждого начертания, хэш пикселей отличается от неизвестного семейства.
