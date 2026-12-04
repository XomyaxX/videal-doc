/** §9.8: токены холста в обеих темах — контраст текста ≥ 4.5:1 (WCAG AA), фокус ≥ 3:1; сетка 4/8; движение 120–240 мс. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import path from "path";

const canvas = readFileSync(path.join(process.cwd(), "src/app/(office)/canvas/[id]/canvas.css"), "utf8");

function block(css: string, selector: string): Record<string, string> {
  const i = css.indexOf(`${selector} {`);
  assert.ok(i >= 0, `нет блока ${selector}`);
  const body = css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

function theme(dark: boolean) {
  const vars = { ...block(canvas, ".cv-root"), ...(dark ? block(canvas, "html.dark .cv-root") : {}) };
  const get = (v: string, depth = 0): string => {
    const raw = v.startsWith("--") ? vars[v] : v;
    assert.ok(raw, `нет ${v}`);
    const m = raw.match(/^var\((--[\w-]+)\)$/);
    return m && depth < 10 ? get(m[1], depth + 1) : raw;
  };
  return get;
}

function lum(hex: string) {
  const h = hex.replace("#", "");
  assert.match(h, /^[0-9a-f]{6}$/i, hex);
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Пары «текст на фоне» из макета 2.1-a: панели, приложение, холст, ввод, акцентные состояния, бейджи типа, тосты. */
const TEXT_PAIRS: [string, string][] = [
  ["--cv-text", "--cv-bg-panel"],
  ["--cv-text", "--cv-bg-app"],
  ["--cv-text", "--cv-bg-elev"],
  ["--cv-text", "--cv-bg-input"],
  ["--cv-text-2", "--cv-bg-panel"],
  ["--cv-text-2", "--cv-bg-app"],
  ["--cv-text-2", "--cv-bg-canvas"],
  ["--cv-text-3", "--cv-bg-panel"],
  ["--cv-text-3", "--cv-bg-input"],
  ["--cv-text-on-accent", "--cv-accent"],
  ["--cv-text-on-accent", "--cv-accent-hover"],
  ["--cv-accent-text", "--cv-bg-panel"],
  ["--cv-accent-text", "--cv-accent-soft"],
  ["--cv-accent-text", "--cv-row-sel"],
  ["--cv-kind-design-fg", "--cv-kind-design-bg"],
  ["--cv-kind-board-fg", "--cv-kind-board-bg"],
  ["--cv-tip-fg", "--cv-tip-bg"],
  ["--cv-sticky-ink", "--cv-sticky"],
  ["--cv-danger", "--cv-bg-panel"],
];

/** rgba(…) поверх непрозрачного фона → hex (для soft-токенов тёмной темы). */
function flat(get: (v: string) => string, tok: string, under: string): string {
  const c = get(tok);
  const m = c.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  if (!m) return c;
  const base = get(under).replace("#", "");
  const a = Number(m[4]);
  return "#" + [1, 2, 3].map((i, k) => Math.round(Number(m[i]) * a + parseInt(base.slice(k * 2, k * 2 + 2), 16) * (1 - a)).toString(16).padStart(2, "0")).join("");
}

for (const dark of [false, true]) {
  test(`контраст ≥ 4.5:1 — ${dark ? "тёмная" : "светлая"} тема`, () => {
    const get = theme(dark);
    for (const [fg, bg] of TEXT_PAIRS) {
      const r = contrast(flat(get, fg, "--cv-bg-panel"), flat(get, bg, "--cv-bg-panel"));
      assert.ok(r >= 4.5, `${fg} на ${bg}: ${r.toFixed(2)}`);
    }
    assert.ok(contrast(get("--cv-focus"), get("--cv-bg-panel")) >= 3, "кольцо фокуса ≥ 3:1");
    assert.ok(contrast(get("--cv-border-control"), get("--cv-bg-input")) >= 3 || contrast(get("--cv-border-control"), get("--cv-bg-panel")) >= 3, "граница поля ≥ 3:1");
    assert.ok(contrast(get("--cv-sel"), get("--cv-bg-canvas")) >= 3, "выделение на холсте ≥ 3:1");
  });
}

test("тёмная тема: тёмный холст и панели", () => {
  const get = theme(true);
  assert.ok(lum(get("--cv-bg-canvas")) < 0.05, "холст тёмный");
  assert.ok(lum(get("--cv-bg-panel")) < 0.05);
});

test("сетка 4/8, шкала шрифтов, движение 120–240 мс", () => {
  const v = block(canvas, ".cv-root");
  for (const [k, val] of Object.entries(v)) {
    if (k.startsWith("--cv-s-")) assert.equal(parseInt(val) % 4, 0, `${k}=${val}`);
    if (k.startsWith("--cv-r-") && k !== "--cv-r-full") assert.equal(parseInt(val) % 2, 0, `${k}=${val}`);
    if (k.startsWith("--cv-h-")) assert.equal(parseInt(val) % 4, 0, `${k}=${val}`);
    if (k.startsWith("--cv-d-")) {
      const ms = parseInt(val);
      assert.ok(ms >= 120 && ms <= 240, `${k}=${val}`);
    }
  }
  assert.deepEqual(["11", "12", "13", "14", "16", "20", "24"].map((s) => parseInt(v[`--cv-fs-${s}`])), [11, 12, 13, 14, 16, 20, 24]);
  assert.ok(canvas.includes("@media (prefers-reduced-motion: reduce)"), "reduced motion");
  assert.ok(canvas.includes("html.motion-reduce .cv-root"), "настройка CRM «Анимации: выкл»");
  // CRM-переменные внутри .cv-root идут через токены
  for (const k of ["--card", "--line", "--muted", "--navy", "--paper", "--ink"]) assert.match(v[k] ?? "", /^var\(--cv-/, k);
});

test("без внешних ресурсов (CDN, Google Fonts)", () => {
  assert.ok(!/https?:\/\//.test(canvas.replace(/\/\*[\s\S]*?\*\//g, "")), "в canvas.css нет внешних URL");
});
