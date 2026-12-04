"use client";

/** Окно «Действия». Команды приходят из registerAction, ядро списка не наполняет. */
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import {
  actionsChord,
  actionsPaletteSnapshot,
  groupOf,
  listActions,
  searchActions,
  setActionsPalette,
  subscribeActions,
  subscribeActionsPalette,
  toggleActionsPalette,
  type ActionCommand,
} from "@/lib/canvas-design/view-proto/actions-search";
import "./actions.css";

function typingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable));
}

export function ActionsPalette() {
  const palette = useSyncExternalStore(subscribeActionsPalette, actionsPaletteSnapshot, actionsPaletteSnapshot);
  const commands = useSyncExternalStore(subscribeActions, listActions, listActions);
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const chord = actionsChord(event);
      if (!chord) return;
      const inside = Boolean(root.current?.contains(event.target as Node));
      if (chord === "k" && !inside) return;
      if (!inside && typingTarget(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) toggleActionsPalette();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return palette.open ? <ActionsDialog key={palette.session} commands={commands} root={root} /> : null;
}

function ActionsDialog({
  commands,
  root,
}: {
  commands: readonly ActionCommand[];
  root: RefObject<HTMLDivElement | null>;
}) {
  const [query, setQuery] = useState("");
  const [hi, setHi] = useState(0);
  const found = searchActions(commands, query);
  const active = found.length ? Math.min(hi, found.length - 1) : 0;
  const run = (cmd: ActionCommand) => {
    setActionsPalette(false);
    cmd.run?.();
  };
  const onKey = (event: React.KeyboardEvent) => {
    if (event.code === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setActionsPalette(false);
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
  let lastGroup = "";
  return (
    <div className="cv-actions-back" onMouseDown={() => setActionsPalette(false)}>
      <div
        className="cv-actions"
        role="dialog"
        aria-modal="true"
        aria-label="Действия"
        data-testid="actions-palette"
        ref={root}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={onKey}
      >
        <div className="cv-actions-h">
          <span>Действия</span>
          <span className="cv-kbd">Ctrl+K</span>
          <span className="cv-kbd">Ctrl+/</span>
        </div>
        <input
          autoFocus
          value={query}
          placeholder="Поиск команд и плагинов"
          aria-label="Поиск команд и плагинов"
          data-testid="actions-search"
          onChange={(event) => {
            setQuery(event.target.value);
            setHi(0);
          }}
        />
        <div className="cv-actions-list" role="listbox" aria-label="Результаты">
          {found.length ? found.map((item, index) => {
            const group = groupOf(item);
            const header = group !== lastGroup;
            lastGroup = group;
            const on = index === active;
            return (
              <span key={item.id}>
                {header ? <div className="cv-actions-group">{group}</div> : null}
                <button
                  type="button"
                  role="option"
                  aria-selected={on}
                  className={`cv-actions-item ${on ? "is-on" : ""}`}
                  data-testid={`actions-item-${item.id}`}
                  onMouseEnter={() => setHi(index)}
                  onClick={() => run(item)}
                >
                  <span>{item.label}</span>
                  {item.hint ? <span className="cv-kbd">{item.hint}</span> : null}
                </button>
              </span>
            );
          }) : (
            <div className="cv-actions-empty" data-testid="actions-empty">
              {query.trim() ? "Ничего не найдено" : "Команд пока нет. Их добавит поток плагинов."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
