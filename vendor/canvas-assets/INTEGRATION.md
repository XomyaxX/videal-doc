# Интеграция @videal-doc/canvas-assets (+ canvas-fonts) в CRM Видеал.Док

Для интегратора (Видеал.Док-разработчик). Готовое предложение лежит в **`integration/canvas-assets.diff`**. Это `diff -ruN` от текущего рабочего дерева `demo-src`: ветка `canvas-2.1` @ f839368 плюс незакоммиченные правки на 2026-11-10 23:18 (Омск, UTC+6); sha256 файлов базы — в `integration/BASE-SHA256.txt`. В CRM **не применено**.

Как проверяли (в изолированной копии CRM в `/tmp`, сам `demo-src` не трогали): `patch -p1` применяется чисто, после `prisma generate` команда `tsc --noEmit` даёт 0 ошибок, `npm test` CRM проходит 58/58 (тест `canvas-media` обновлён в том же diff).

## 1. Что меняет diff

| Файл | Изменение |
|---|---|
| `package.json` | `@videal-doc/canvas-assets` и `@videal-doc/canvas-fonts` как `file:vendor/…` (по образцу export-import); `overrides.sharp = 0.35.5` (CVE, см. №5) |
| `next.config.ts` | `serverExternalPackages` += canvas-assets, canvas-fonts, libheif-js, dompurify; `outputFileTracingIncludes` для `/api/canvas/**` += `dist/**` пакета (воркер `heic-thread.js` грузится по пути), `libheif-js/wasm-bundle.js` + `libheif-wasm/libheif-bundle.js`, `canvas-fonts/ttf/**` + `fonts.json` |
| `src/lib/files.ts` | В `MAGIC` добавлены HEIC, MP4, WebM, SVG через `sniffMedia` из `./core`. Как и GIF, они **не входят в общий ALLOWED** и принимаются только с `extraMimes` холста |
| `src/lib/canvas-media.ts` | `CanvasLimits` += `heic`/`video`/`svg` `{enabled, maxBytes}` (необязательные поля, совместимо со старым кодом) |
| `src/lib/canvas-assets.ts` | `CANVAS_ACCEPT` из env (`CANVAS_ACCEPT_HEIC`/`SVG` включены по умолчанию, `CANVAS_ACCEPT_VIDEO=1` нужно задать явно); `CANVAS_MAX_UPLOAD_BYTES`; `canvasLimits()` строится из `acceptList` пакета (один список для UI и сервера, отдаётся через существующий `GET /api/canvas/limits`); `uploadViaPipeline`: HEIC/SVG/видео → `processCanvasUpload`, сохраняются `asset`, `original`, `poster`, в строку пишутся `kind`/`originalFileId`/`posterFileId`/`name`; `AssetError` → `CanvasError` с тем же статусом и текстом. **JPEG/PNG/WebP/GIF идут по вашему коду из a88c1b0 без изменений** (GIF: stored + PNG-превью) |
| `api/canvas/[id]/assets/route.ts` | Ранний 413 по наибольшему включённому лимиту; необязательное поле `poster` (PNG из браузера) |
| `api/canvas/[id]/assets/[key]/route.ts` | Для `image/svg+xml` добавлены `SVG_RESPONSE_HEADERS` (CSP без скриптов + nosniff) |
| `prisma/schema.prisma` | `CanvasAsset` += `kind` (default `"image"`), `posterFileId?`, `originalFileId?`, `sourceRef?`, `name` (default `""`) — **аддитивно**, по SCHEMA v1.2 §3.4. Миграцию делает интегратор (SCHEMA.md правит только он) |
| `DesignHost.tsx` | `insertImages`: HEIC → JPEG в Web Worker (`heicToJpegInWorker`), при ошибке отправляется HEIC и сервер конвертирует сам; видео → `videoPoster` в поле `poster`; лимит — по типу из `limits`, никаких захардкоженных «15 МБ» |
| `canvas-media.test.ts` | Ожидания под новый единый список (база + HEIC + SVG; видео выключено) |

## 2. Сервер: память и очередь

HEIC декодируется в `worker_threads` (`execArgv: []`), по одному файлу; в очереди до 4 файлов, дальше — 503 `BUSY` «Сервер занят обработкой HEIC, попробуйте через минуту». Через 30 с простоя воркер завершается, и RSS возвращается к ~144 МБ (12 Мп, пик ~330–415 МБ). При `next start` на 51 это укладывается в текущие лимиты процесса. По умолчанию HEIC конвертирует браузер (`CANVAS_HEIC_BROWSER`, выключается значением `0`), а сервер только подстраховывает, поэтому серверная нагрузка редкая.

## 3. CSP

`'wasm-unsafe-eval'` в `script-src` и `worker-src 'self' blob:` — в `next.config.ts` CRM уже есть. Файл SVG отдаётся с отдельной CSP (`SVG_RESPONSE_HEADERS`).

## 4. Шрифты (`modules/canvas-fonts`)

1. `vendor/canvas-fonts` → зависимость `file:` (есть в diff).
2. `woff2/` и `fonts.css` скопировать в `public/fonts/` (пути в CSS — `/fonts/<Family>/<file>.woff2`). Подключить `fonts.css` в layout холста. Внешних CDN нет.
3. Сервер: `ttfFiles()` → resvg (`fontFiles`), `pdfFonts({families})` → `fonts` у export-import PDF ≥ 0.1.4 (по элементу на начертание; промежуточные веса — через `weight`, см. №6).

## 5. Порядок включения

1. Применить diff, сделать миграцию, скопировать `vendor/`, выполнить `npm i`.
2. Smoke: загрузить HEIC с iPhone, SVG-логотип, «злой» SVG (`fixtures/svg/script.svg` — `<script>` должен исчезнуть), GIF.
3. Видео — только после решения владельца по лимиту (№3).

## Открытые вопросы

1. **Лимит фото 25 МБ** — по умолчанию взят из BRIEF (решение SEO 22:52, PLAN §9.11 Р1). Если владелец оставит 15, задайте `CANVAS_MAX_IMAGE_MB=15`; HEIC и SVG пойдут за ним автоматически.
2. **HEIC: LGPL-3.0 и патенты HEVC.** Библиотеку выбрал SEO (22:52): libheif-js без модификаций, тексты лицензий в `licenses/`. Риск патентов HEVC (libde265 декодирует HEVC) остаётся юридическим вопросом для **владельца**. Пакет его не решает: HEIC выключается одной переменной `CANVAS_ACCEPT_HEIC=0`, и тогда пользователь увидит «Фото HEIC пока не принимаются — сохраните как JPEG».
3. **Видео: лимит 15 МБ и включение** — PLAN §9.11 №7 ждёт владельца. По умолчанию видео выключено (`TYPE_DISABLED` 415). Постер делает браузер; ffmpeg не используется и не нужен.
4. **GIF в CRM уже сделан иначе, чем в §3.4.** В a88c1b0 GIF хранится как stored file + PNG в `previewStoredFileId`, `mime` = `image/gif`. Пакет по §3.4 возвращает PNG в `asset`, а GIF — в `original`. В diff ваш путь GIF не тронут, чтобы не ломать уже залитое; перевести GIF на `originalFileId` можно позже одной строкой в `uploadCanvasAsset`.
5. **sharp 0.35.4 в CRM уязвим**: GHSA-wq5f-xc86-pv6w / CVE-2026-96889 (librsvg в prebuilt libvips, RCE на glibc, high). В diff это `overrides.sharp = 0.35.5`. Пакет требует peer ≥ 0.35.5, а превью SVG делает через resvg, а не через sharp/librsvg.
6. **Веса 500/600 в PDF.** Закрыто в export-import 0.1.4 (другая сессия, 23:20 Омск: `PdfFont.weight` + `pickPdfFace`). `canvas-fonts.pdfFonts()` переведён на этот API: по элементу на начертание, промежуточные веса передаются через `weight`. Нужен export-import **≥ 0.1.4**; в `vendor/` CRM уже 0.1.4. Ключи вида `500normal` больше не используются.
7. **win32** — проверен список бинарников (`npm run platforms`: только WASM, у sharp и resvg есть пакеты `win32-x64`), но на настоящей Windows пакет не запускали. Проверить в win-pack 2.1.
8. **lru-cache — BlueOak-1.0.0** (через jsdom). Лицензия пермиссивная, но в явном списке ТЗ её нет; она уже есть в CRM через export-import. Нужно подтверждение SEO или владельца.
9. **Фикстуры HEIC «iPhone 12 Мп»** синтетические (pillow-heif, `irot` = 90°, EXIF 6 вписан). При smoke стоит проверить хотя бы одно настоящее фото с iPhone.
10. **Пакет `canvas-fonts`** вынесен в отдельный модуль `modules/canvas-fonts/`, как требует BRIEF (в постановке задачи было «всё в assets-pipeline»). Архивы названы по BRIEF: `canvas-assets-*.tgz` / `canvas-fonts-*.tgz` (а не `assets-pipeline-*.tar.gz`).
11. **SVG**: SMIL-анимация (`animate*`/`set`) удаляется полностью, а не только её `href`, — проще и безопаснее. Если мудборду нужна анимация SVG, это отдельное решение.
