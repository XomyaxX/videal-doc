/** Частоты §2.4 (мс между отправками) и лимит сервера. */
export const RATES = { cursor: 50, selection: 100, viewport: 200, drag: 33, following: 0 } as const;
export type RateField = keyof typeof RATES;
/** Сервер режет > 40 сообщений/с — клиент сам не шлёт чаще, объединяя поля в одно сообщение. */
export const MIN_MESSAGE_GAP_MS = 25;
export const SELECTION_MAX = 200;
export const CURSOR_HIDE_MS = 30_000;
export const INTERPOLATION_MS = 100;
