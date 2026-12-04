# Лицензии — @videal-doc/canvas-fonts 0.1.0

Все шрифты взяты из официальных источников (релиз автора или официальный репозиторий Google Fonts для ParaType), sha256 архивов закреплены в `scripts/build.py`. Тексты лицензий — `licenses/<Family>/`.

| Семейство | Версия | Источник | Дата | Лицензия | Текст |
|---|---|---|---|---|---|
| Inter | 4.1 (Version 4.001) | https://github.com/rsms/inter/releases/tag/v4.1 — `Inter-4.1.zip` (extras/ttf, web/*.woff2) | 2024-11-16 | SIL OFL 1.1 | `licenses/Inter/OFL.txt` |
| Roboto | 3.016 | https://github.com/googlefonts/roboto-3-classic/releases/tag/v3.016 — `Roboto_v3.016.zip` (web/static) | 2026-06-17 | SIL OFL 1.1 | `licenses/Roboto/OFL.txt` |
| PT Sans | 2.003W | ParaType, через официальный репозиторий Google Fonts https://github.com/google/fonts/tree/468fc9162a8de64e4aa49a289b0ddcfc94ba072b/ofl/ptsans | 2010-09-21 (ParaType); коммит google/fonts 2026-10-23 | SIL OFL 1.1, RFN «PT Sans», «ParaType» | `licenses/PT_Sans/OFL.txt` |
| PT Serif | 1.000W | ParaType, https://github.com/google/fonts/tree/f0f048639276f7abf542bc3956cc3672ef114e17/ofl/ptserif | 2010 (ParaType); коммит google/fonts 2026-10-23 | SIL OFL 1.1, RFN «PT Sans», «PT Serif», «ParaType» | `licenses/PT_Serif/OFL.txt` |
| Montserrat | 7.222 | https://github.com/JulietaUla/Montserrat/releases/tag/v7.222 (fonts/ttf, fonts/webfonts) | 2021-08-11 | SIL OFL 1.1 | `licenses/Montserrat/OFL.txt` |
| DejaVu Sans | 2.37 | https://github.com/dejavu-fonts/dejavu-fonts/releases/tag/version_2_37 (как есть, те же файлы, что в `src/fonts` CRM) | 2016-06-17 | Bitstream Vera Fonts License + Arev; изменения DejaVu — public domain | `licenses/DejaVu_Sans/LICENSE.txt` |

Примечания:
- **OFL 1.1** разрешает коммерческое использование, встраивание в PDF и раздачу как веб-шрифта. Шрифты нельзя продавать отдельно, и при модификации нельзя использовать RFN. Мы ничего не модифицируем: WOFF2 — официальный (Inter, Montserrat) или сжатие без изменения данных (OFL-FAQ 2.2.1). Подмножеств (subsetting) нет.
- **DejaVu / Bitstream Vera** — свободная лицензия, коммерческое использование разрешено. В явном списке ТЗ (MIT/ISC/Apache/BSD/OFL/CC0) её нет, но ТЗ прямо говорит «DejaVu Sans как есть», и эти же файлы уже стоят в CRM (фаза 1).
- Dev-зависимости (в поставку не входят): vitest (MIT), pngjs (MIT), playwright-core (Apache-2.0), локальный `@videal-doc/canvas-export-import` (свой). Сборочные инструменты — fonttools (MIT), brotli (MIT); они только для `scripts/build.py`.
