/** Изоляция unit-тестов Холста от .env: Prisma Client при импорте сам вызывает dotenv (без override).
 *  Пустые значения ставятся до загрузки Prisma, чтобы продакшен-флаги не меняли умолчания.
 *  Подключается первым: node --import tsx --import ./src/lib/canvas-test-isolate-env.ts --test ...
 *  Тесты, которым нужен конкретный флаг, задают его сами и восстанавливают в afterEach.
 */
export const CANVAS_ENV_FLAG_KEYS = [
  "CANVAS_ACCEPT_VIDEO",
  "CANVAS_ACCEPT_HEIC",
  "CANVAS_ACCEPT_SVG",
  "CANVAS_MAX_IMAGE_MB",
  "CANVAS_MAX_VIDEO_MB",
  "CANVAS_MAX_HEIC_MB",
  "CANVAS_MAX_SVG_MB",
  "CANVAS_HEIC_BROWSER",
] as const;

export type CanvasEnvFlagKey = (typeof CANVAS_ENV_FLAG_KEYS)[number];

/** Запомнить текущие значения и выставить пустые (умолчания кода). */
export function isolateCanvasEnvFlags(): Partial<Record<CanvasEnvFlagKey, string | undefined>> {
  const saved: Partial<Record<CanvasEnvFlagKey, string | undefined>> = {};
  for (const k of CANVAS_ENV_FLAG_KEYS) {
    saved[k] = process.env[k];
    process.env[k] = "";
  }
  return saved;
}

/** Вернуть значения, сохранённые isolateCanvasEnvFlags. */
export function restoreCanvasEnvFlags(saved: Partial<Record<CanvasEnvFlagKey, string | undefined>>): void {
  for (const k of CANVAS_ENV_FLAG_KEYS) {
    const v = saved[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

isolateCanvasEnvFlags();
