// Общие константы и клиентский helper загрузки файлов в задачу /prod (кусками, обходит лимиты прокси).
export const PROD_UPLOAD_MAX_BYTES = 5 * 1024 * 1024 * 1024; // 5 ГБ
export const PROD_UPLOAD_CHUNK = 16 * 1024 * 1024; // 16 МБ (ниже любого client_max_body_size на прокси)
export const PROD_UPLOAD_TOO_BIG = "Файл слишком большой (максимум 5 ГБ)";

export async function uploadProdTaskFile(
  taskId: string,
  file: File,
  kind: string,
  onProgress?: (pct: number) => void,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  if (file.size > PROD_UPLOAD_MAX_BYTES) return { ok: false, error: PROD_UPLOAD_TOO_BIG };
  if (file.size === 0) return { ok: false, error: "Пустой файл" };
  const total = Math.max(1, Math.ceil(file.size / PROD_UPLOAD_CHUNK));
  const uploadId = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  for (let i = 0; i < total; i++) {
    const fd = new FormData();
    fd.set("uploadId", uploadId);
    fd.set("chunkIndex", String(i));
    fd.set("chunkTotal", String(total));
    fd.set("fileName", file.name);
    fd.set("mime", file.type || "");
    fd.set("kind", kind);
    fd.set("chunk", file.slice(i * PROD_UPLOAD_CHUNK, Math.min(file.size, (i + 1) * PROD_UPLOAD_CHUNK)), "chunk");
    let res: Response | null = null;
    for (let attempt = 0; attempt < 3 && !res?.ok; attempt++) {
      res = await fetch(`/api/prod/tasks/${taskId}/files/chunk`, { method: "POST", body: fd }).catch(() => null);
      if (res && (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 413)) break;
    }
    if (!res) return { ok: false, error: "Сеть оборвалась при загрузке" };
    if (res.status === 413) return { ok: false, error: PROD_UPLOAD_TOO_BIG };
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, error: String(data.error || `Ошибка загрузки (${res.status})`) };
    onProgress?.(Math.round(((i + 1) / total) * 100));
    if (i === total - 1) return { ok: true, data };
  }
  return { ok: false, error: "Ошибка загрузки" };
}
