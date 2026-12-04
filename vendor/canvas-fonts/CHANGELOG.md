# Changelog — @videal-doc/canvas-fonts

## 0.1.0 — 2026-11-10 (Омск, UTC+6)

- Inter 4.1, Roboto 3.016, PT Sans 2.003W, PT Serif 1.000W, Montserrat 7.222, DejaVu Sans 2.37: 25 файлов, TTF 9,11 МБ, WOFF2 2,75 МБ (бюджет 12/5).
- `fonts.json`, `fonts.css` (`font-display: swap`, `/fonts/...`), лицензии по семействам.
- API: `manifest`, `families`, `findFamily`, `resolveFamily`, `ttfFiles` (DejaVu первым), `pdfFonts` (по элементу на начертание, промежуточные веса через `weight` — под export-import ≥ 0.1.4), `jsPdfStyleKey`, `matchFace`.
- Тесты: 63 (PNG/PDF через export-import с фразой «Съешь же ещё этих мягких французских булок», браузер Chrome).
