/**
 * Ошибки пакета @videal-doc/canvas-export-import ≥0.1.3 → ответ CRM. Сверяем по `code`, не по тексту
 * (тексты пакета английские/могут меняться). Без зависимостей — покрыто unit-тестом.
 */
export type ExportErrorMapping = { status: number; message: string; payload: Record<string, unknown> };

export const EXPORT_ERROR_TEXT = {
  EMPTY_SCENE: "Нечего экспортировать: сцена, фрейм или выделение пустые",
  FRAME_NOT_FOUND: "Выбранные фреймы не найдены — возможно, их удалили. Обновите выделение и повторите экспорт",
  EXPORT_TIMEOUT_ASSET: "Экспорт прерван: картинка не загрузилась вовремя. Повторите позже",
  EXPORT_TIMEOUT_PAGE: "Экспорт прерван: страница PDF собиралась слишком долго. Повторите позже или экспортируйте меньше фреймов",
  EXPORT_TIMEOUT: "Экспорт не уложился во время. Повторите позже",
} as const;

const secs = (ms: unknown) => (typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? ` (${Math.round(ms / 100) / 10} с)` : "");

export function mapExportError(e: unknown): ExportErrorMapping | null {
  const code = e && typeof e === "object" ? (e as { code?: unknown }).code : undefined;
  if (code === "EMPTY_SCENE") return { status: 422, message: EXPORT_ERROR_TEXT.EMPTY_SCENE, payload: { code } };
  if (code === "FRAME_NOT_FOUND") {
    const raw = (e as { details?: { missing?: unknown } }).details?.missing;
    const missing = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string").slice(0, 200) : [];
    return { status: 422, message: EXPORT_ERROR_TEXT.FRAME_NOT_FOUND, payload: { code, missing } };
  }
  if (code === "EXPORT_TIMEOUT") {
    // 0.1.4 ExportTimeoutError: details { stage: 'asset'|'page', timeoutMs, assetId?, nodeIds?, page?, frameId? }
    const d = ((e as { details?: Record<string, unknown> }).details ?? {}) as Record<string, unknown>;
    const stage = d.stage === "asset" || d.stage === "page" ? d.stage : undefined;
    const base = stage === "asset" ? EXPORT_ERROR_TEXT.EXPORT_TIMEOUT_ASSET : stage === "page" ? EXPORT_ERROR_TEXT.EXPORT_TIMEOUT_PAGE : EXPORT_ERROR_TEXT.EXPORT_TIMEOUT;
    const where = stage === "page" && typeof d.page === "number" ? ` Страница ${d.page}.` : "";
    const payload: Record<string, unknown> = { code, stage: stage ?? null };
    if (typeof d.page === "number") payload.page = d.page;
    if (typeof d.frameId === "string") payload.frameId = d.frameId;
    if (Array.isArray(d.nodeIds)) payload.nodeIds = d.nodeIds.filter((x): x is string => typeof x === "string").slice(0, 50);
    return { status: 504, message: `${base}${secs(d.timeoutMs)}.${where}`.replace(/\.\./g, "."), payload };
  }
  return null;
}

/** Таймауты экспорта из env (0.1.4): пусто/мусор → дефолт пакета; 0 — без таймаута (как в пакете). */
export const DEFAULT_EXPORT_ASSET_TIMEOUT_MS = 15_000;
export const DEFAULT_EXPORT_PAGE_TIMEOUT_MS = 60_000;
export function parseTimeoutMs(raw: string | undefined, def: number): number {
  if (raw == null || raw.trim() === "") return def;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return def;
  return Math.round(n);
}
export function exportTimeouts(env: Record<string, string | undefined> = process.env) {
  return {
    assetTimeoutMs: parseTimeoutMs(env.CANVAS_EXPORT_ASSET_TIMEOUT_MS, DEFAULT_EXPORT_ASSET_TIMEOUT_MS),
    pageTimeoutMs: parseTimeoutMs(env.CANVAS_EXPORT_PAGE_TIMEOUT_MS, DEFAULT_EXPORT_PAGE_TIMEOUT_MS),
  };
}

/** Предупреждение пакета о пропущенных фреймах → русский текст для заголовка ответа (часть frameIds не найдена). */
export function exportWarningText(warnings: string[]): string | null {
  if (!warnings.length) return null;
  const skipped = warnings.some((w) => /фреймы не найдены и пропущены|not found/i.test(w));
  return skipped ? "Часть выбранных фреймов не найдена — PDF собран из остальных" : null;
}
