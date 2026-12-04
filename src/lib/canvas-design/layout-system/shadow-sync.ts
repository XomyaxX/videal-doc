/**
 * Тень эффекта «Тень» на холсте (QA P1-4). Konva не рисует shadow* у Group (ни обычной, ни кэшированной),
 * поэтому тень ставится на сами фигуры узла: Konva рисует её нативно и без обрезки по рамке.
 * Хит-прямоугольники и внутренняя тень пропускаются.
 */
import Konva from "konva";
import type { shadowView } from "./effects";

const SKIP_SHADOW = /(^|\s)(vd-hit|vd-image-alpha-hit|vd-fx-inner)(\s|$)/;
const SHADOW_KEYS = ["shadowColor", "shadowOpacity", "shadowBlur", "shadowOffsetX", "shadowOffsetY", "shadowEnabled"] as const;

/** Поставить/снять тень у фигур группы. Атрибут меняется только если другой — иначе бесконечный batchDraw. */
export function syncShadows(group: Konva.Container, shadow: ReturnType<typeof shadowView> | null): boolean {
  let changed = false;
  for (const s of group.find((x: Konva.Node) => x instanceof Konva.Shape) as Konva.Shape[]) {
    if (SKIP_SHADOW.test(s.name())) continue;
    if (shadow) {
      for (const k of SHADOW_KEYS) {
        if (s.getAttr(k) !== shadow[k]) {
          s.setAttr(k, shadow[k]);
          changed = true;
        }
      }
      if (!s.getAttr("vdFxShadow")) s.setAttr("vdFxShadow", true);
    } else if (s.getAttr("vdFxShadow")) {
      s.setAttrs({ shadowEnabled: false, vdFxShadow: false });
      changed = true;
    }
  }
  return changed;
}
