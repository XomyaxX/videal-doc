"use client";

import { useState } from "react";
import { appendIndexes, commitInsert, type PluginContext } from "@/lib/canvas-design/plugins/api";
import { autoflowPairs, connectorNode, type Routing } from "@/lib/canvas-design/plugins/autoflow";

const ROUTES: { id: Routing; label: string }[] = [
  { id: "straight", label: "Прямая" },
  { id: "elbow", label: "Ломаная" },
  { id: "curve", label: "Кривая" },
];

export function AutoflowPanel({ host }: { host: PluginContext }) {
  const [routing, setRouting] = useState<Routing>("elbow");
  const pairs = host.pageId ? autoflowPairs(host.ix, host.selected, host.pageId) : [];

  const connect = () => {
    if (!host.pageId) {
      host.say("Страница ещё не открыта");
      return;
    }
    if (pairs.length === 0) {
      host.say("Выделите хотя бы два объекта на странице");
      return;
    }
    const indexes = appendIndexes(host.doc, host.pageId, pairs.length);
    const nodes = pairs.flatMap(([fromId, toId], i) => {
      const n = connectorNode(host.ix, fromId, toId, host.pageId, indexes[i] ?? "a0", routing);
      return n ? [n] : [];
    });
    if (!nodes.length) {
      host.say("Не удалось построить связь");
      return;
    }
    commitInsert(host.doc, nodes, host.stopUndo);
    host.setSelected(nodes.map((n) => n.id));
    host.say(nodes.length === 1 ? "Связь добавлена" : `Связей: ${nodes.length}`);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1">
        {ROUTES.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`vd-canvas-btn ${routing === opt.id ? "vd-canvas-btn-on" : ""}`}
            aria-pressed={routing === opt.id}
            onClick={() => setRouting(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <p className="cv-muted text-[length:var(--cv-fs-11)]">Связей по выделению: {pairs.length}. Стрелка едет за объектами.</p>
      <button type="button" className="vd-canvas-btn" data-testid="plugin-autoflow-apply" onClick={connect}>
        Соединить по порядку
      </button>
    </div>
  );
}
