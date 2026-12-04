// Общие константы загрузок CRM (клиент и сервер). Решение владельца 12.11: вложения CRM до 5 ГБ.
export const CRM_UPLOAD_CHUNK_BYTES = 16 * 1024 * 1024; // кусок ≤ 16 МБ (как у Холста): прокси и память видят только кусок
/** Файл больше этого клиент шлёт кусками на /api/upload/chunk и передаёт в форму id готового файла. */
export const CRM_SINGLE_POST_BYTES = 16 * 1024 * 1024;
/** Подпись лимита для интерфейса (сервер берёт CRM_MAX_UPLOAD_MB из .env, по умолчанию — AppSettings.maxUploadMb). */
export const CRM_UPLOAD_LABEL = "до 5 ГБ";
export const CRM_UPLOAD_CLIENT_MAX_BYTES = 5 * 1024 * 1024 * 1024;

export function formatBytesRu(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  if (mb >= 1024) {
    const gb = mb / 1024;
    return `${Number.isInteger(gb) ? gb : Math.round(gb * 10) / 10} ГБ`;
  }
  return `${Number.isInteger(mb) ? mb : Math.round(mb * 10) / 10} МБ`;
}

export function tooBigText(maxBytes: number) {
  const f = formatBytesRu(maxBytes);
  return `Файл больше ${f}: можно загрузить до ${f}`;
}
