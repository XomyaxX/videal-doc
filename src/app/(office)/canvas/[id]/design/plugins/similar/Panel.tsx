"use client";

import { useState } from "react";
import type { PluginContext } from "@/lib/canvas-design/plugins/api";
import { SIMILAR_KEYS, similarIds, type SimilarKey } from "@/lib/canvas-design/plugins/similar";

const LABELS: Record<SimilarKey, string> = {
  type: "Тип",
  fill: "Заливка",
  stroke: "Обводка",
  font: "Шрифт",
  size: "Размер",
  name: "Имя",
};

export function SimilarPanel({ host }: { host: PluginContext }) {
  const [keys, setKeys] = useState<SimilarKey[]>(["type", "fill"]);
  const [includeHidden, setIncludeHidden] = useState(false);
  const sample = host.selected.find((id) => host.ix.byId[id] && host.ix.byId[id].type !== "page") ?? "";

  const toggle = (key: SimilarKey) => {
    setKeys((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  };

  const apply = () => {
    if (!sample) {
      host.say("Выделите слой-образец");
      return;
    }
    if (!host.pageId) {
      host.say("Страница ещё не открыта");
      return;
    }
    if (keys.length === 0) {
      host.say("Отметьте, что сравнивать");
      return;
    }
    const ids = similarIds(host.ix, host.pageId, sample, keys, includeHidden);
    if (ids.length === 0) {
      host.say("Похожих слоёв нет");
      return;
    }
    host.setSelected(ids);
    host.say(ids.length === 1 ? "Только этот слой" : `Выделено слоёв: ${ids.length}`);
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="cv-muted text-[length:var(--cv-fs-11)]">Образец — первый выделенный слой. Ищем на текущей странице.</p>
      <div className="flex flex-wrap gap-1">
        {SIMILAR_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            className={`vd-canvas-btn ${keys.includes(key) ? "vd-canvas-btn-on" : ""}`}
            aria-pressed={keys.includes(key)}
            onClick={() => toggle(key)}
          >
            {LABELS[key]}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-[length:var(--cv-fs-12)]">
        <input type="checkbox" checked={includeHidden} onChange={(e) => setIncludeHidden(e.target.checked)} />
        Включая скрытые
      </label>
      <button type="button" className="vd-canvas-btn" data-testid="plugin-similar-apply" onClick={apply}>
        Выделить похожие
      </button>
    </div>
  );
}
