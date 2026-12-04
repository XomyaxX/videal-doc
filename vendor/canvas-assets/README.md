# @videal-doc/canvas-assets 0.1.0

Конвейер ассетов раздела «Холст» CRM Видеал.Док (сборки 2.1/2.1b): распознавание типа, GIF → PNG, HEIC → JPEG, санитайз SVG, постер видео, лимиты с понятными русскими ошибками. Это чистые функции: без БД, без диска, без сети, без телеметрии. Содержимое файлов в лог не пишется.

- Node ≥ 22.13, ESM + d.ts. Точки входа: `.` (Node), `./core` (изоморфный: sniff, лимиты, ошибки), `./browser`, `./browser/heic-worker`.
- Пиры: `sharp >=0.35.5 <0.36` (уже есть в CRM; **0.35.4 уязвим**, см. INTEGRATION «Открытые вопросы» №5) и необязательный `@resvg/resvg-js ^2.6.2` (PNG-превью SVG).
- ТЗ: `BRIEF.md` (изменения ТЗ от 22:53 учтены). Интеграция в CRM: `INTEGRATION.md` и `integration/canvas-assets.diff` (это предложение, в CRM оно **не применено**).

## API (Node)

| Функция | Что делает | Ошибки (`AssetError.code` → HTTP) |
|---|---|---|
| `sniffMedia(buf, name?)` → `{mime, kind, ext, extMismatch}` | Определяет тип по магическим байтам: JPEG/PNG/WebP/GIF87a/89a, HEIC/HEIF (`ftypheic/heix/hevc/mif1/msf1…`), AVIF (→ `null`), MP4/MOV, WebM/Matroska, SVG по тексту (BOM, UTF-16). Расширение файла не учитывается. Возвращает `kind: 'image'\|'svg'\|'gif'\|'heic'\|'video'\|null` | — |
| `gifToStill(buf)` → `{png, width, height, frames, delayMs, loop}` | Первый кадр GIF в PNG через sharp. Мусор после трейлера допускается | `DECODE_FAILED` 415, `TOO_MANY_PIXELS` 422 |
| `sanitizeSvg(text, {maxBytes, maxDepth, maxNodes})` → `{svg, removed[], width, height}` | DOMPurify 3 + jsdom по whitelist. Удаляет: `script`, `foreignObject`, `on*`, внешние `href/xlink:href` (остаются `#id` и `data:image/png\|jpeg\|webp\|gif` у `<image>`), `url(http…)`, DOCTYPE/`<!ENTITY>` и ссылки на сущности, `<style>` с `@import` или внешним `url()`, SMIL-анимацию (`animate*`/`set`). На выходе — валидный SVG (повторный разбор и проверка). Глубина ≤ 64, элементов ≤ 50 000, размер ≤ `CANVAS_MAX_IMAGE_MB` | `TOO_LARGE` 413, `SVG_INVALID` 422, `SVG_TOO_COMPLEX` 422 |
| `SVG_RESPONSE_HEADERS` | Заголовки для отдачи SVG: CSP `default-src 'none'; style-src 'unsafe-inline'` и `nosniff` | — |
| `heicToJpeg(buf, {quality=85, maxBytes, maxPixels, mode, maxQueue=4, idleMs=30000, mozjpeg=false})` → `{jpeg, width, height}` | HEIC/HEIF → JPEG через libheif-js (WASM) и sharp. Берётся основное изображение. Поворот и отражение из контейнера (`irot`/`imir`) применяются; EXIF Orientation по спецификации HEIF игнорируется, поэтому двойного поворота нет. В JPEG нет EXIF/GPS. Декодируется по одному файлу за раз (очередь 1) в `worker_threads`; воркер завершается после простоя, и память WASM освобождается. `shutdownHeic()`, `heicQueueSize()` | `TOO_LARGE` 413, `UNSUPPORTED_TYPE`/`DECODE_FAILED` 415, `TOO_MANY_PIXELS` 422, `BUSY` 503 (очередь полна) |
| `imageInfo(buf)`, `svgToPng(svg, {maxEdge=1600, fontFiles})` | Размеры с учётом ориентации. PNG-превью SVG через resvg (шрифты — из `@videal-doc/canvas-fonts`) | `DECODE_FAILED`, `TOO_MANY_PIXELS` |
| `processCanvasUpload({bytes, name}, {limits, accept, heic, videoPoster, svgRaster, fontFiles})` | Всё вместе для `uploadCanvasAsset`. Порядок: пустой → размер (лимит своего типа; для неизвестного типа — наибольший) → тип → флаг типа → конвертация. Результат: `{kind, sourceKind, sourceMime, asset, original, poster, raster, frames?, durationSec?, removed, warnings}`. `asset`/`raster` = `{bytes, mime, width, height}` совместимо с `resolveAsset` из export-import | все перечисленные + `TYPE_DISABLED` 415, `POSTER_INVALID` 422 |
| `precheckUpload(head, size, name, {limits, accept})` | Ранний 413/415 по первым байтам и размеру, до чтения всего тела | `TOO_LARGE`, `UNSUPPORTED_TYPE`, `TYPE_DISABLED` |
| `limitsFromEnv(env, base)`, `limitsForClient(limits, accept)`, `acceptList(accept)`, `DEFAULT_LIMITS`, `DEFAULT_ACCEPT` | Лимиты из env и ответ для `GET /api/canvas/limits`. Один список типов для `<input accept>`, подсказки и сервера | — |

Что лежит на холсте и что хранится (SCHEMA v1.2 §3.4):

| Вход | `asset` (на холст) | `original` | `poster` |
|---|---|---|---|
| JPEG/PNG/WebP | как есть | — | — |
| GIF | PNG первого кадра (анимация на холсте не показывается) | GIF | — |
| HEIC/HEIF | JPEG | HEIC | — |
| SVG | санитизированный SVG | — (неочищенный оригинал не хранится) | PNG-превью (resvg) |
| MP4/WebM | видео как есть | — | PNG от браузера (`videoPoster`) |

Ошибки: `AssetError extends Error` с полями `code`, `status` (400/413/415/422/503), `details` (только размеры и типы, без содержимого) и `toJSON()` → `{error, code, status}`. Тексты рассчитаны на пользователя: «Фото больше 25 МБ», «Фото HEIC больше 25 МБ», «Видео больше 15 МБ», «Подходят JPEG, PNG, WebP, GIF, HEIC и SVG», «Фото HEIC пока не принимаются — сохраните как JPEG».

## Лимиты и флаги

| Что | Умолчание | env |
|---|---|---|
| Фото JPEG/PNG/WebP/GIF | **25 МБ** (решение SEO 22:52) | `CANVAS_MAX_IMAGE_MB` |
| HEIC | = лимит фото (25 МБ) | `CANVAS_MAX_HEIC_MB` (необязательно) |
| SVG | = лимит фото (25 МБ) | `CANVAS_MAX_SVG_MB` (необязательно) |
| Видео | 15 МБ (PLAN §9.11 №7 — вопрос владельцу) | `CANVAS_MAX_VIDEO_MB` |
| Постер видео | 2 МБ | — |
| Пикселей в картинке | 120 млн (как `limitInputPixels` в CRM) | — |
| Типы (`DEFAULT_ACCEPT`) | GIF, HEIC, SVG — включены; видео — **выключено** | в CRM по предложению: `CANVAS_ACCEPT_HEIC/SVG/VIDEO` |

## Браузер (`./browser`)

- `heicToJpegInWorker(file, {quality, maxBytes, maxPixels, timeoutMs, keepWorker, createWorker})` → `{jpeg: Blob, width, height}`. Работает в Web Worker (`heic-worker.js`, ESM, грузит `libheif-js/libheif-wasm/libheif-bundle.mjs`, WASM встроен в бандл, сети нет). По умолчанию воркер завершается после ответа, чтобы освободить память WASM. `disposeHeicWorker()`.
- `videoPoster(file, {atSec, maxEdge=1600, maxBytes, timeoutMs})` → `{png: Blob, width, height, videoWidth, videoHeight, durationSec}`. Кадр снимается через `<video>` + canvas, без ffmpeg; кодеки — те, что умеет браузер (H.264/VP8/VP9).
- **CSP**: нужны `script-src … 'wasm-unsafe-eval'` и `worker-src 'self' blob:`. В `next.config.ts` CRM оба уже есть, проверено тестом в Chrome под CSP CRM. Под строгой CSP без `'wasm-unsafe-eval'` HEIC даёт понятную ошибку (негативный тест), и тогда работает серверный фоллбэк.

## HEIC: libheif-js — решение SEO 22:52

| | Значение |
|---|---|
| Библиотека | `libheif-js` **1.23.5** (внутри libheif 1.23.5 + декодер HEVC libde265, сборка Emscripten). Немодифицированная npm-зависимость: не правится, не вендорится, не бандлится с изменениями |
| Лицензия | **LGPL-3.0** — текст в `licenses/`, исходники: https://github.com/catdad-experiments/libheif-js/tree/v1.23.5 и https://github.com/strukturag/libheif/tree/v1.23.5 |
| Размер | 8,7 МБ в `node_modules` (`libheif.wasm` 1,4 МБ + JS-бандлы) |
| Нативные бинарники | **нет**, только JS + WASM. На win32-x64 работает без сборки (`npm run platforms`) |
| Скорость / память (12 Мп, 3024×4032, Node 24, linux-x64; пустой node — 41 МБ RSS) | синтетическая фикстура 23 КБ: **0,86 с, пик 332 МБ, после завершения воркера 144 МБ**. «Шумное» фото 9,6 МБ (как с камеры): **1,9 с, пик 414 МБ, после 164 МБ**. Режим `inline` (без воркера): 0,8 с / 324 МБ / 208 МБ, и память не возвращается — поэтому по умолчанию `thread` |

Сравнение, по которому выбирали (`node scripts/bench-heic.mjs <file> --alt=<node_modules>`, каждый кандидат в отдельном процессе):

| Кандидат | Лицензия | win32 | 12 Мп: время / пик RSS | Итог |
|---|---|---|---|---|
| **libheif-js + sharp (этот пакет, worker)** | LGPL-3.0 + Apache-2.0 | да (WASM) | 0,86 с / 332 МБ (шумное 1,9 с / 414 МБ) | **выбран**: JPEG 413 КБ (mozjpeg — опция), память возвращается |
| heic-convert 2.1.0 (на libheif-js) | ISC + LGPL-3.0 | да | 0,76 с / 254 МБ (шумное 2,2 с / 443 МБ) | JPEG в 2,4 раза больше (jpeg-js), нет очереди и `irot` → свою обёртку |
| sharp 0.35 prebuilt (libvips + libheif) | Apache-2.0 / LGPL | да | HEVC не декодирует (в prebuilt только AVIF) | нет |
| elheif 0.1.0 | MIT | WASM | без бандлера в Node не грузится | нет |
| @saschazar/wasm-heif 2.0.0 | MIT | WASM | в README признаются сбои декодирования, не обновлялся | нет |
| heic2any 0.0.4 / heic-to 1.6.7 | MIT / LGPL | только браузер | — | нет (на сервере нужен фоллбэк) |

## Шрифты

PNG-превью SVG и рендер `svgToPng` используют `@videal-doc/canvas-fonts` (`modules/canvas-fonts`, отдельный пакет): `fontFiles: ttfFiles()`, DejaVu Sans идёт первым как фоллбэк resvg.

## Сборка и проверки

```
npm ci
npm run check      # typecheck + vitest (84) + build + smoke + platforms
npm audit          # 0 уязвимостей
npm run fixtures   # пересобрать фикстуры (python3 + pillow-heif + ffmpeg, только для разработки)
```

Тесты (vitest 5, 6 файлов, 84 теста): `sniff` 23, `svg` 27 (каждый «злой» SVG очищен и рендерится resvg без ошибок), `gif` 7, `heic` 9 (ориентация `irot` и `irot`+EXIF 6, лимиты, очередь/BUSY, битые файлы), `pipeline` 10 (порядок проверок, коды 400/413/415/422, совместимость с `exportPng` из export-import), `browser` 8 (настоящий Chrome под CSP CRM: HEIC в воркере, постер MP4/WebM, негатив со строгой CSP).

Фикстуры в `fixtures/` — свои, CC0, сделаны `scripts/make-fixtures.py`. HEIC «iPhone 12 Мп» собраны pillow-heif с `irot` и EXIF как у iPhone; с самого iPhone их не снимали (см. «Открытые вопросы»).
