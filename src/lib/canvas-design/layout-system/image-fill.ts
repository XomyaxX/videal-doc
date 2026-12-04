/**
 * Тип заливки «Картинка». Файл, Fit/Crop/Tile и слайдеры не здесь (поток F).
 * Холст такую заливку не рисует: paintProps для image возвращает null.
 */
import type { ImagePaint, Paint } from "@/lib/canvas-ydoc";
import { switchGradient } from "./gradient";

/** Смена типа заливки. «image» пишет ImagePaint, остальные типы — switchGradient. */
export function switchFill(prev: Paint, type: string): Paint {
  if (type !== "image") return switchGradient(prev, type);
  const keep = prev.type === "image";
  const next: ImagePaint = {
    type: "image",
    assetId: keep ? prev.assetId : "",
    fit: keep ? prev.fit : "fill",
    opacity: prev.opacity,
    visible: prev.visible,
  };
  return next;
}
