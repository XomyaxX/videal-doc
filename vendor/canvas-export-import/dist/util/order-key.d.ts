/** Валиден ли ключ для fractional-indexing (те же правила, что isValidIndex в realtime). */
export declare function isValidIndex(key: unknown): key is string;
/** Ключ строго между a и b (null — край списка). */
export declare function generateKeyBetween(a: string | null | undefined, b: string | null | undefined): string;
/** n возрастающих ключей между a и b. */
export declare function generateNKeysBetween(a: string | null | undefined, b: string | null | undefined, n: number): string[];
//# sourceMappingURL=order-key.d.ts.map