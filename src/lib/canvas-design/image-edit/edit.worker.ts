/// Воркер полного кадра. Без DOM-страницы: OffscreenCanvas и стек операций.
import { MAX_EDIT_PIXELS, renderImageBuffer } from "./render-result";
import type { ImageOp } from "./types";

type Req = { id: number; blob: Blob; ops: ImageOp[] };
type Res =
  | { id: number; ok: true; blob: Blob; width: number; height: number; maskRuns: number[] }
  | { id: number; ok: false; error: string };

const scope = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<Req>) => void) | null;
  postMessage: (data: Res) => void;
};

async function render(blob: Blob, ops: ImageOp[]): Promise<Omit<Res & { ok: true }, "id" | "ok">> {
  const bmp = await createImageBitmap(blob);
  try {
    if (bmp.width * bmp.height > MAX_EDIT_PIXELS) throw new Error("Слишком большой кадр");
    const canvas = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Нет холста");
    ctx.drawImage(bmp, 0, 0);
    const raw = ctx.getImageData(0, 0, bmp.width, bmp.height);
    const rendered = renderImageBuffer({ width: bmp.width, height: bmp.height, data: raw.data }, ops);
    const out = new OffscreenCanvas(rendered.width, rendered.height);
    const octx = out.getContext("2d");
    if (!octx) throw new Error("Нет холста");
    const id = octx.createImageData(rendered.width, rendered.height);
    id.data.set(rendered.image.data);
    octx.putImageData(id, 0, 0);
    const png = await out.convertToBlob({ type: "image/png" });
    return { blob: png, width: rendered.width, height: rendered.height, maskRuns: rendered.maskRuns };
  } finally {
    bmp.close();
  }
}

scope.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg || typeof msg.id !== "number") return;
  void render(msg.blob, Array.isArray(msg.ops) ? msg.ops : [])
    .then((out) => scope.postMessage({ id: msg.id, ok: true, ...out }))
    .catch((e: unknown) => scope.postMessage({ id: msg.id, ok: false, error: e instanceof Error ? e.message : "Не удалось посчитать кадр" }));
};
