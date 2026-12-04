"use client";

/** Окно «Ресурсы». Пункты приходят из registerResource, ядро списка не наполняет. */
import { useState, useSyncExternalStore } from "react";
import {
  RESOURCE_TABS,
  listResources,
  resourcesPanelSnapshot,
  searchResources,
  setResourcesPanel,
  subscribeResources,
  subscribeResourcesPanel,
  type ResourceEntry,
  type ResourceTab,
} from "@/lib/canvas-design/view-proto/resources-panel";
import "./resources.css";

const EMPTY: Record<ResourceTab, string> = {
  plugins: "Плагинов пока нет. Их добавит поток плагинов.",
  components: "Компонентов пока нет. Их добавит поток компонентов.",
  assets: "Ассетов пока нет.",
};

export function ResourcesPanel() {
  const panel = useSyncExternalStore(subscribeResourcesPanel, resourcesPanelSnapshot, resourcesPanelSnapshot);
  const entries = useSyncExternalStore(subscribeResources, listResources, listResources);
  return panel.open ? <ResourcesDialog key={panel.session} entries={entries} /> : null;
}

function ResourcesDialog({ entries }: { entries: readonly ResourceEntry[] }) {
  const [tab, setTab] = useState<ResourceTab>("plugins");
  const [query, setQuery] = useState("");
  const [hi, setHi] = useState(0);
  const found = searchResources(entries, tab, query);
  const active = found.length ? Math.min(hi, found.length - 1) : 0;
  const run = (item: ResourceEntry) => {
    setResourcesPanel(false);
    item.run?.();
  };
  const onKey = (event: React.KeyboardEvent) => {
    if (event.code === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setResourcesPanel(false);
      return;
    }
    if (event.code === "ArrowDown" || event.code === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (!found.length) return;
      const dir = event.code === "ArrowDown" ? 1 : -1;
      setHi((value) => (Math.min(value, found.length - 1) + dir + found.length) % found.length);
      return;
    }
    if (event.code === "Enter" && found[active]) {
      event.preventDefault();
      event.stopPropagation();
      run(found[active]);
    }
  };
  return (
    <div className="cv-resources-back" onMouseDown={() => setResourcesPanel(false)}>
      <div
        className="cv-resources"
        role="dialog"
        aria-modal="true"
        aria-label="Ресурсы"
        data-testid="resources-panel"
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={onKey}
      >
        <div className="cv-resources-h">
          <span>Ресурсы</span>
          <span className="cv-kbd">Shift+I</span>
        </div>
        <input
          autoFocus
          value={query}
          placeholder="Поиск"
          aria-label="Поиск ресурсов"
          data-testid="resources-search"
          onChange={(event) => {
            setQuery(event.target.value);
            setHi(0);
          }}
        />
        <div className="cv-resources-tabs" role="tablist" aria-label="Разделы">
          {RESOURCE_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? "is-on" : ""}
              data-testid={`resources-tab-${item.id}`}
              onClick={() => {
                setTab(item.id);
                setHi(0);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="cv-resources-list" role="listbox" aria-label="Результаты">
          {found.length ? found.map((item, index) => {
            const on = index === active;
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={on}
                className={`cv-resources-item ${on ? "is-on" : ""}`}
                data-testid={`resources-item-${item.id}`}
                onMouseEnter={() => setHi(index)}
                onClick={() => run(item)}
              >
                <span>{item.label}</span>
                {item.hint ? <span className="cv-kbd">{item.hint}</span> : null}
              </button>
            );
          }) : (
            <div className="cv-resources-empty" data-testid="resources-empty">
              {query.trim() ? "Ничего не найдено" : EMPTY[tab]}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
