# Changelog — @videal-doc/canvas-assets

## 0.1.0 — 2026-11-10 (Омск, UTC+6)

- Первая версия: `sniffMedia`, `gifToStill`, `sanitizeSvg` + `SVG_RESPONSE_HEADERS`, `heicToJpeg` (libheif-js в worker_threads, очередь 1), `imageInfo`, `svgToPng` (resvg), `processCanvasUpload`/`precheckUpload`, лимиты (`limitsFromEnv`, `limitsForClient`, `acceptList`), `AssetError` с кодами 400/413/415/422/503.
- Браузер: `heicToJpegInWorker`, `videoPoster`.
- По изменению ТЗ 22:53: лимит фото 25 МБ; HEIC и SVG по умолчанию следуют `CANVAS_MAX_IMAGE_MB`; HEIC включён по умолчанию (решение SEO), видео выключено.
- peer `sharp >=0.35.5` (CVE-2026-96889 в 0.35.4).
- Тесты: 84 (vitest), из них 8 — в настоящем Chrome под CSP CRM.
- Предложение интегратору: `integration/canvas-assets.diff` (не применено).
