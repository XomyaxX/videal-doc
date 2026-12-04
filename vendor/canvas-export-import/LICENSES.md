# Лицензии зависимостей — @videal-doc/canvas-export-import

Проверено 10.11.2026 (Омск, UTC+6), версия пакета 0.1.1: `package.json` каждого пакета в `node_modules` + `license-checker-rseidelsohn --production`.
Разрешённый список задачи: MIT / Apache-2.0 / ISC / BSD / OFL; исключения ниже утверждены SCHEMA.md v1.1 (§2.2 Q5, §2.3 «Лицензия»).

## Прямые зависимости (runtime)

| Пакет | Версия | Лицензия | Где используется | Статус |
|---|---|---|---|---|
| `@resvg/resvg-js` (+ `@resvg/resvg-js-linux-x64-gnu`) | 2.6.2 | **MPL-2.0** | PNG на сервере (`/node`) | ✅ **принято** (SCHEMA v1.1 §2.3, SEO) — немодифицированная зависимость, см. ниже |
| `jspdf` | 4.2.1 | MIT | PDF (`/node`, `/browser`) | ✅ |
| `svg2pdf.js` | 2.9.0 | MIT | PDF (`/node`, `/browser`) | ✅ |
| `jsdom` | 31.0.0 | MIT | DOM для svg2pdf в Node | ✅ |
| `pdfjs-dist` | 6.5.438 (диапазон >=4.10.38 <7, проверено и на 4.10.38) | Apache-2.0 | импорт PDF | ✅ |
| `@napi-rs/canvas` (+ `-linux-x64-gnu`) | 1.1.0 (диапазон `^0.1.65` или `^1`) | MIT (внутри Skia — BSD-3-Clause) | растр PDF-страниц, измерение текста | ✅ |
| `fractional-indexing` | 4.0.0 | CC0-1.0 (public domain) | валидные ключи `index` при импорте | ✅ допущено SCHEMA §2.2 Q5 (та же зависимость, что в modules/realtime) |

## Dev-зависимости (только тесты/сборка, в CRM не попадают)

| Пакет | Версия | Лицензия |
|---|---|---|
| `typescript` | 5.9.3 | Apache-2.0 |
| `vitest` | 5.1.0 | MIT |
| `pixelmatch` | 8.0.0 | ISC |
| `pngjs` | 7.0.0 | MIT |
| `yjs` | 13.6.x | MIT (только тесты Y.Text; в рантайме пакет от yjs не зависит) |
| `@types/node`, `@types/jsdom`, `@types/pngjs` | 24.x / 30.x / 6.x | MIT |

## Транзитивные (production) вне «MIT/ISC»

Всего production-пакетов в дереве: 62 в 0.1.0 (MIT 49, ISC 1, BSD-2 2, BSD-3 1, Apache-2.0 2, …); в 0.1.1 добавлен один — `fractional-indexing` (CC0-1.0, без своих зависимостей).

| Пакет | Лицензия | Откуда | Комментарий |
|---|---|---|---|
| `dompurify` 3.4.17 | MPL-2.0 **OR** Apache-2.0 | jspdf (optional, `html()`-плагин) | выбираем Apache-2.0 ✅ |
| `lru-cache` 11.x | BlueOak-1.0.0 | jsdom | пермиссивная (аналог MIT), формально вне списка — отметить |
| `pako` 2.2.0 | MIT AND Zlib | jspdf | Zlib — пермиссивная ✅ |
| `rgbcolor` 1.0.1 | MIT* (лицензия в README) | jspdf → canvg (optional) | ✅ |
| `entities`, `webidl-conversions` | BSD-2-Clause | jsdom | ✅ |
| `tough-cookie` | BSD-3-Clause | jsdom | ✅ |
| `xml-name-validator` | Apache-2.0 | jsdom | ✅ |

## resvg-js (MPL-2.0) — решение принято

Решение владельца (SCHEMA.md v1.1 §2.3 «Лицензия», подтверждено SEO 10.11.2026): `@resvg/resvg-js` остаётся
**немодифицированной npm-зависимостью** (PLAN §1.2). Исходники resvg не правим, не вендорим и не патчим (никаких `patch-package`).
MPL-2.0 — копилефт на уровне файлов: при использовании без изменений обязанностей по раскрытию нашего кода нет; текст лицензии
поставляется в самом npm-пакете. Если resvg когда-нибудь понадобится изменить — сначала отдельное решение владельца.
Замена на `@napi-rs/canvas` (MIT) — только при реальной проблеме; код PNG изолирован в `src/node/png.ts` (`svgToPng`).

## Шрифты

В пакет шрифты **не входят**. Тесты и значения по умолчанию берут DejaVu Sans/Bold из системы (`/usr/share/fonts/truetype/dejavu`,
лицензия Bitstream Vera/DejaVu — свободная, совместима с OFL-политикой; в CRM уже лежит в `src/fonts`). Дополнительно проверен
Noto Sans (OFL-1.1) через `fontFiles`.

## Безопасность (npm audit)

`npm audit --omit=dev` → **0 vulnerabilities**; `npm audit` (вместе с dev) → 0 vulnerabilities (10.11.2026).
