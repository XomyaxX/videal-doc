import { CRM_SINGLE_POST_BYTES, CRM_UPLOAD_CHUNK_BYTES, CRM_UPLOAD_CLIENT_MAX_BYTES, tooBigText } from "./upload-limits";

/**
 * Большие вложения CRM из браузера (до 5 ГБ). Файл ≤ 16 МБ уходит в форме как раньше; больше — кусками ≤ 16 МБ
 * на /api/upload/chunk, а в форму вместо файла кладётся «staged:<id>». Маршруты принимают и то, и другое (big-upload.ts).
 */
export type CrmUploadProgress = { name: string; pct: number };

export class CrmUploadError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function stageFile(file: File, onProgress?: (p: CrmUploadProgress) => void): Promise<{ id: string; staged: string; name: string; mime: string; size: number }> {
  if (file.size === 0) throw new CrmUploadError(400, "Пустой файл");
  if (file.size > CRM_UPLOAD_CLIENT_MAX_BYTES) throw new CrmUploadError(413, tooBigText(CRM_UPLOAD_CLIENT_MAX_BYTES));
  const total = Math.max(1, Math.ceil(file.size / CRM_UPLOAD_CHUNK_BYTES));
  const uploadId = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  let data: Record<string, unknown> = {};
  for (let i = 0; i < total; i++) {
    const fd = new FormData();
    fd.set("uploadId", uploadId);
    fd.set("chunkIndex", String(i));
    fd.set("chunkTotal", String(total));
    fd.set("size", String(file.size));
    fd.set("fileName", file.name);
    fd.set("mime", file.type || "");
    fd.set("chunk", file.slice(i * CRM_UPLOAD_CHUNK_BYTES, Math.min(file.size, (i + 1) * CRM_UPLOAD_CHUNK_BYTES)), "chunk");
    let res: Response | null = null;
    for (let attempt = 0; attempt < 3 && !res; attempt++) {
      res = await fetch("/api/upload/chunk", { method: "POST", body: fd }).catch(() => null);
    }
    if (!res) throw new CrmUploadError(599, "Сеть оборвалась при загрузке — попробуйте ещё раз");
    data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new CrmUploadError(res.status, String(data.error || (res.status === 413 ? tooBigText(CRM_UPLOAD_CLIENT_MAX_BYTES) : `Ошибка загрузки (${res.status})`)));
    onProgress?.({ name: file.name, pct: Math.round(((i + 1) / total) * 100) });
  }
  return data as { id: string; staged: string; name: string; mime: string; size: number };
}

/** Заменить в форме большие файлы (> 16 МБ) на «staged:<id>» — после загрузки кусками. Порядок полей сохраняется. */
export async function stageBigFiles(fd: FormData, onProgress?: (p: CrmUploadProgress) => void): Promise<FormData> {
  const entries = Array.from(fd.entries());
  if (!entries.some(([, v]) => v instanceof File && v.size > CRM_SINGLE_POST_BYTES)) return fd;
  const out = new FormData();
  for (const [k, v] of entries) {
    if (v instanceof File && v.size > CRM_SINGLE_POST_BYTES) {
      const r = await stageFile(v, onProgress);
      out.append(k, r.staged);
    } else if (v instanceof File) out.append(k, v, v.name);
    else out.append(k, v);
  }
  return out;
}

/** fetch формы с большими файлами: сначала куски, затем сама форма. Ошибка загрузки → ответ с JSON { error } (как у сервера). */
export async function postFormWithBigFiles(url: string, fd: FormData, init: RequestInit = {}, onProgress?: (p: CrmUploadProgress) => void): Promise<Response> {
  let body: FormData;
  try {
    body = await stageBigFiles(fd, onProgress);
  } catch (e) {
    const status = e instanceof CrmUploadError ? e.status : 400;
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Ошибка загрузки" }), { status, headers: { "content-type": "application/json" } });
  }
  return fetch(url, { method: "POST", ...init, body });
}
