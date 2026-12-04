/**
 * Ключи порядка соседей (fractional index) — SCHEMA v1.1 §2.2 Q5 / §2.3 «Индексы импорта».
 * Реализация — `fractional-indexing` (CC0, rocicorp), base62, как в modules/realtime:
 *   generateKeyBetween(null, null) = 'a0', ('a0', null) = 'a1', (null, 'a0') = 'Zz', ('a0', 'a1') = 'a0V'.
 */
import { generateKeyBetween as gkb, generateNKeysBetween as gnkb } from 'fractional-indexing';
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** Валиден ли ключ для fractional-indexing (те же правила, что isValidIndex в realtime). */
export function isValidIndex(key) {
    if (typeof key !== 'string' || key.length < 2 || key.length > 512)
        return false;
    if (![...key].every((c) => DIGITS.includes(c)))
        return false;
    try {
        gkb(key, null);
        return true;
    }
    catch {
        return false;
    }
}
/** Ключ строго между a и b (null — край списка). */
export function generateKeyBetween(a, b) {
    if (a != null && b != null && a >= b)
        throw new Error(`order key: a >= b (${a} >= ${b})`);
    return gkb(a ?? null, b ?? null);
}
/** n возрастающих ключей между a и b. */
export function generateNKeysBetween(a, b, n) {
    if (a != null && b != null && a >= b)
        throw new Error(`order key: a >= b (${a} >= ${b})`);
    return gnkb(a ?? null, b ?? null, n);
}
//# sourceMappingURL=order-key.js.map