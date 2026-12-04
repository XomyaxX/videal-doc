import type { ImageBuffer } from "./buffer";
import { replay } from "./apply";
import { compositeMask, encodeMaskRle } from "./mask";
import type { ImageOp } from "./types";

/** Больше этого полный кадр не считаем: и воркер, и запасной путь. */
export const MAX_EDIT_PIXELS = 80_000_000;

export type RenderedEdit = {
  image: ImageBuffer;
  width: number;
  height: number;
  /** Пусто, если маска нулевая или RLE длиннее 80 000 чисел. */
  maskRuns: number[];
};

/** Повтор стека. Исходный буфер не меняется. Маска стирания остаётся отдельно от RGB. */
export function renderImageBuffer(src: ImageBuffer, ops: ImageOp[]): RenderedEdit {
  const st = replay(src, ops);
  const image = compositeMask(st.image, st.mask);
  const runs = encodeMaskRle(st.mask);
  let useful = false;
  for (let i = 0; i < runs.length; i += 2) if (runs[i] !== 0) useful = true;
  return { image, width: image.width, height: image.height, maskRuns: useful && runs.length < 80_000 ? runs : [] };
}
