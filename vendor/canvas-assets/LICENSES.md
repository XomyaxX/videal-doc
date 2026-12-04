# Лицензии — @videal-doc/canvas-assets 0.1.0

Разрешено ТЗ: MIT/ISC/Apache-2.0/BSD/OFL/CC0; LGPL — только `libheif-js` как немодифицированная npm-зависимость (решение SEO 22:52). GPL/AGPL/некоммерческих здесь нет, ffmpeg не используется. Список снят `npm ls --omit=dev --all` на 2026-11-10 (Омск, UTC+6).

## Прямые зависимости и пиры

| Пакет | Версия | Лицензия | Роль | Замечание |
|---|---|---|---|---|
| **libheif-js** | 1.23.5 | **LGPL-3.0** (так в package.json; внутри libheif 1.23.5 — LGPL-3.0, libde265 — LGPL-3.0) | HEIC → RGBA (WASM) | Немодифицированная зависимость: ставится из npm, не правится, не вендорится. При распространении (win-pack) кладём `licenses/libheif-js-1.23.5-LGPL-3.0.txt` + `licenses/GPL-3.0-referenced-by-LGPL-3.0.txt` и ссылки на исходники: https://github.com/catdad-experiments/libheif-js/tree/v1.23.5, https://github.com/strukturag/libheif/tree/v1.23.5, https://github.com/strukturag/libde265. Пользователь может заменить пакет своей сборкой (файл `node_modules/libheif-js` отдельный) — это требование LGPL §4 выполнено |
| dompurify | 3.4.17 | MPL-2.0 **OR** Apache-2.0 | санитайз SVG | Выбираем **Apache-2.0**. Текст — `licenses/dompurify-LICENSE.txt` |
| jsdom | 31.0.0 | MIT | DOM для DOMPurify на сервере | Уже в CRM (export-import) |
| sharp (peer) | ≥ 0.35.5 | Apache-2.0 (libvips внутри `@img/sharp-*` — LGPL-3.0, уже в стеке CRM) | GIF-кадр, JPEG-кодер | Не новая зависимость CRM, нужно только поднять версию |
| @resvg/resvg-js (peer, необязательный) | 2.6.2 | MPL-2.0 | PNG-превью SVG | Уже в CRM (export-import). MPL-2.0 — файловый copyleft, без изменений исходников годится для коммерции. В явном списке ТЗ его нет, но владелец уже принял его в фазе 1 |

## Транзитивные (production)

| Лицензия | Пакеты |
|---|---|
| MIT | @exodus/bytes, @types/trusted-types, bcp-47, bcp-47-match, data-urls, decimal.js, html-encoding-sniffer, is-alphabetical, is-alphanumerical, is-decimal, is-potential-custom-element-name, parse5, parse5-parser-stream, punycode, tldts, tldts-core, tr46, undici, w3c-xmlserializer, whatwg-mimetype, whatwg-url, xmlchars |
| BSD-2-Clause / BSD-3-Clause | entities, webidl-conversions / tough-cookie |
| ISC | saxes |
| Apache-2.0 | xml-name-validator |
| **BlueOak-1.0.0** | lru-cache 11.5.3 (прямая зависимость jsdom 31). Пермиссивная лицензия (OSI), коммерческое использование разрешено, но в явном списке ТЗ её нет. Тот же пакет уже стоит в CRM через jsdom export-import. См. INTEGRATION «Открытые вопросы» №8 |

## Dev-only (в поставку не входят)

typescript (Apache-2.0), vitest (MIT), esbuild (MIT), playwright-core (Apache-2.0), pngjs (MIT), @types/* (MIT). Хромиум для browser-тестов — системный `/usr/bin/google-chrome`, не из npm.

## Свои файлы

- Код пакета — собственность Видеал (`UNLICENSED`, private).
- `fixtures/` — собственные, **CC0-1.0**: сгенерированы `scripts/make-fixtures.py` (Pillow/pillow-heif/ffmpeg использованы только как инструменты разработки и в пакет не входят) и SVG, написанные вручную.
