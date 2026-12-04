/**
 * Размер файла в JSON и UI. Prisma BigInt в JS — bigint, JSON.stringify на нём падает.
 * Number безопасен до 2^53−1 (~8 ПБ); лимит загрузки CRM сейчас 5 ГБ.
 */

export const JS_SAFE_MAX = Number.MAX_SAFE_INTEGER;
/** Историческая обрезка Int (2^31−1). В БД могла остаться у файлов ≥ 2 ГБ до этого пакета. */
export const DB_INT_MAX = 2_147_483_647;

export function asSize(v: bigint | number | string | null | undefined): number {
  if (v == null || v === "") return 0;
  if (typeof v === "bigint") return Number(v);
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Запись размера в BigInt-колонку: полный размер, без обрезки до 2^31−1. */
export function dbSize(n: number): number {
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

/** Чтобы bigint уходил в JSON как число (API, RSC, UI). */
export function installBigIntJson(): void {
  const proto = BigInt.prototype as unknown as { toJSON?: () => number };
  if (typeof proto.toJSON === "function") return;
  Object.defineProperty(BigInt.prototype, "toJSON", {
    value() {
      return Number(this as bigint);
    },
    configurable: true,
    enumerable: false,
  });
}
