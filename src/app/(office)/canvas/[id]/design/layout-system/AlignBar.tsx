"use client";

/** Ряд «Выравнивание» как в панели Figma: 6 кнопок, затем распределение. Хоткеи Alt+A/D/W/S/H/V. */
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignHorizontalSpaceAround,
  AlignHorizontalSpaceBetween,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalSpaceAround,
  AlignVerticalSpaceBetween,
} from "lucide-react";
import { alignNodes, distributeNodes, equalizeNodes, type AlignMode } from "@/lib/canvas-design/layout-system/align";
import type { NodeData } from "@/lib/canvas-ydoc";
import type { LayoutApi } from "./api";

const ALIGNS: { mode: AlignMode; hint: string; Icon: typeof AlignHorizontalJustifyStart }[] = [
  { mode: "left", hint: "Влево (Alt+A)", Icon: AlignHorizontalJustifyStart },
  { mode: "center", hint: "По центру горизонтально (Alt+H)", Icon: AlignCenterHorizontal },
  { mode: "right", hint: "Вправо (Alt+D)", Icon: AlignHorizontalJustifyEnd },
  { mode: "top", hint: "Вверх (Alt+W)", Icon: AlignVerticalJustifyStart },
  { mode: "middle", hint: "По центру вертикально (Alt+V)", Icon: AlignCenterVertical },
  { mode: "bottom", hint: "Вниз (Alt+S)", Icon: AlignVerticalJustifyEnd },
];

export function AlignBar({ nodes, api, embedded }: { nodes: NodeData[]; api: LayoutApi; embedded?: boolean }) {
  if (api.readOnly || !nodes.length) return null;
  const parent = nodes[0]?.parentId ? api.ix.byId[nodes[0].parentId] : null;
  const run = (result: { patches: Record<string, Partial<NodeData>> } | { error: string }) => {
    if ("error" in result) {
      api.say(result.error);
      return;
    }
    if (Object.keys(result.patches).length) api.onPatchMany(result.patches);
  };
  const body = (
    <div data-testid="inspector-align">
      <div className="cv-align">
        <span className="cv-field-l">Выравнивание</span>
        <div className="cv-align-btns" role="group" aria-label="Выравнивание">
          {ALIGNS.map((a, i) => (
            <button
              key={a.mode}
              type="button"
              className={`vd-canvas-btn cv-align-btn${i === 3 ? " cv-align-split" : ""}`}
              title={a.hint}
              aria-label={a.hint}
              data-testid={`align-${a.mode}`}
              onClick={() => run(alignNodes(nodes, parent ?? null, a.mode))}
            >
              <a.Icon className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
      </div>
      {nodes.length >= 2 ? (
        <div className="cv-align-btns mt-1" role="group" aria-label="Распределение">
          <button type="button" className="vd-canvas-btn cv-align-btn" title="Распределить по горизонтали" aria-label="Распределить по горизонтали" data-testid="distribute-h" onClick={() => run(distributeNodes(nodes, "h"))}>
            <AlignHorizontalSpaceBetween className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="vd-canvas-btn cv-align-btn" title="Распределить по вертикали" aria-label="Распределить по вертикали" data-testid="distribute-v" onClick={() => run(distributeNodes(nodes, "v"))}>
            <AlignVerticalSpaceBetween className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="vd-canvas-btn cv-align-btn" title="Привести отступы к одному по горизонтали" aria-label="Привести отступы к одному по горизонтали" data-testid="equalize-h" onClick={() => run(equalizeNodes(nodes, "h"))}>
            <AlignHorizontalSpaceAround className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="vd-canvas-btn cv-align-btn" title="Привести отступы к одному по вертикали" aria-label="Привести отступы к одному по вертикали" data-testid="equalize-v" onClick={() => run(equalizeNodes(nodes, "v"))}>
            <AlignVerticalSpaceAround className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
  if (embedded) return body;
  return <div className="cv-sec">{body}</div>;
}
