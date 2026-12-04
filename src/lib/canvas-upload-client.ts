import { CANVAS_CHUNK_BYTES } from "./canvas-media";

/**
 * Загрузка файла Холста из браузера: до 16 МБ — одним POST на url (как раньше), больше — кусками ≤16 МБ по порядку на `${url}/chunk`
 * (до 5 ГБ; ни один прокси не видит тело больше куска). Доп. поля (poster, key) уходят с последним куском. Возвращает ответ последнего запроса.
 */
export async function postCanvasUpload(
  url: string,
  file: Blob,
  name: string,
  fields: Record<string, string | Blob> = {},
  onProgress?: (pct: number) => void,
): Promise<Response> {
  const add = (fd: FormData) => {
    for (const [k, v] of Object.entries(fields)) {
      if (typeof v === "string") fd.append(k, v);
      else fd.append(k, v, k === "poster" ? "poster.png" : k);
    }
  };
  if (file.size <= CANVAS_CHUNK_BYTES) {
    const fd = new FormData();
    add(fd);
    fd.append("file", file, name);
    return fetch(url, { method: "POST", body: fd });
  }
  const total = Math.ceil(file.size / CANVAS_CHUNK_BYTES);
  const uploadId = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const mime = (file as File).type || "";
  let res: Response | null = null;
  for (let i = 0; i < total; i++) {
    const fd = new FormData();
    fd.set("uploadId", uploadId);
    fd.set("chunkIndex", String(i));
    fd.set("chunkTotal", String(total));
    fd.set("size", String(file.size));
    fd.set("fileName", name);
    fd.set("mime", mime);
    if (i === total - 1) add(fd);
    fd.set("chunk", file.slice(i * CANVAS_CHUNK_BYTES, Math.min(file.size, (i + 1) * CANVAS_CHUNK_BYTES)), "chunk");
    res = null;
    for (let attempt = 0; attempt < 3 && !res; attempt++) {
      res = await fetch(`${url}/chunk`, { method: "POST", body: fd }).catch(() => null);
    }
    if (!res) return new Response(JSON.stringify({ error: "Сеть оборвалась при загрузке" }), { status: 599, headers: { "content-type": "application/json" } });
    if (!res.ok) return res;
    onProgress?.(Math.round(((i + 1) / total) * 100));
  }
  return res!;
}
