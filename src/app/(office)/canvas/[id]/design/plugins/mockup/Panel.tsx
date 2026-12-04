"use client";

import { useState } from "react";
import type { PluginContext } from "@/lib/canvas-design/plugins/api";
import { DEVICE_KINDS, DEVICE_LABEL, mockupTarget, wrapInMockup, type DeviceKind } from "@/lib/canvas-design/plugins/mockup";

export function MockupPanel({ host }: { host: PluginContext }) {
  const [kind, setKind] = useState<DeviceKind>("phone");
  const target = mockupTarget(host.ix, host.selected);

  const apply = () => {
    if (!host.pageId) {
      host.say("Страница ещё не открыта");
      return;
    }
    if (!target.node) {
      host.say(target.locked ? "Фрейм или картинка заблокированы" : "Выделите фрейм или картинку");
      return;
    }
    const id = wrapInMockup(host.doc, target.node.id, kind, host.stopUndo);
    if (!id) {
      host.say("Слишком маленький слой");
      return;
    }
    host.setSelected([id]);
    host.say(`Рамка: ${DEVICE_LABEL[kind]}`);
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="cv-muted text-[length:var(--cv-fs-11)]">Свой рисунок рамки. Фрейм или картинка входят целиком, без обрезки.</p>
      <div className="flex flex-wrap gap-1">
        {DEVICE_KINDS.map((id) => (
          <button
            key={id}
            type="button"
            className={`vd-canvas-btn ${kind === id ? "vd-canvas-btn-on" : ""}`}
            aria-pressed={kind === id}
            onClick={() => setKind(id)}
          >
            {DEVICE_LABEL[id]}
          </button>
        ))}
      </div>
      <button type="button" className="vd-canvas-btn" data-testid="plugin-mockup-apply" onClick={apply}>
        Надеть рамку
      </button>
    </div>
  );
}
