"use client";

/** Вкладка «Прототип»: реакция по клику и стартовый фрейм. Зритель поля не меняет. */
import { useState } from "react";
import type { NodeData, NodeIndex } from "@/lib/canvas-ydoc";
import { FRAME_PRESET_GROUPS, FRAME_PRESETS } from "@/lib/canvas-design/view-proto/frame-presets";
import {
  deviceChrome,
  frameDevicePatch,
  frameOverflowPatch,
  readFrameOverflow,
  type FrameOverflow,
} from "@/lib/canvas-design/view-proto/frame-present";
import {
  framesOnPage,
  linkRecord,
  normalizeUrl,
  readLink,
  readStartId,
  resolveStart,
  type ProtoAction,
  type ProtoAnimation,
  type PrototypeLink,
} from "@/lib/canvas-design/view-proto/prototype";

const ANIMS: { id: ProtoAnimation; label: string }[] = [
  { id: "instant", label: "Мгновенно" },
  { id: "dissolve", label: "Растворение" },
  { id: "slide", label: "Сдвиг" },
];

const OVERFLOW: { id: FrameOverflow; label: string }[] = [
  { id: "none", label: "Нет" },
  { id: "vertical", label: "По вертикали" },
  { id: "horizontal", label: "По горизонтали" },
  { id: "both", label: "В обе стороны" },
];

function UrlField({ value, disabled, onCommit }: { value: string; disabled: boolean; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <input
      data-testid="proto-url"
      aria-label="Адрес ссылки"
      className="mt-1 w-full"
      disabled={disabled}
      value={v}
      placeholder="https://"
      onChange={(e) => setV(e.target.value)}
      onBlur={() => onCommit(normalizeUrl(v))}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export function PrototypePanel({
  ix,
  pageId,
  nodes,
  canEdit,
  onPatch,
}: {
  ix: NodeIndex;
  pageId: string;
  nodes: NodeData[];
  canEdit: boolean;
  onPatch: (id: string, patch: Partial<NodeData>) => void;
}) {
  const all = Object.values(ix.byId);
  const frames = framesOnPage(all, pageId);
  const page = ix.byId[pageId];
  const storedStart = readStartId(page?.prototypeStart);
  const startValue = storedStart && frames.some((f) => f.id === storedStart) ? storedStart : "";
  const resolved = resolveStart(all, pageId, page?.prototypeStart);
  const resolvedName = frames.find((f) => f.id === resolved)?.name || "фрейм";
  const one = nodes.length === 1 && nodes[0].type !== "page" ? nodes[0] : null;
  const link = one ? readLink(one.prototype) : null;

  const writeLink = (next: PrototypeLink | null) => {
    if (!canEdit || !one) return;
    onPatch(one.id, { prototype: next ? linkRecord(next) : undefined });
  };
  const writeStart = (id: string) => {
    if (!canEdit || !page) return;
    onPatch(page.id, { prototypeStart: id || undefined });
  };
  const setAction = (action: "" | ProtoAction) => {
    const animation = link?.animation ?? "instant";
    if (!action) writeLink(null);
    else if (action === "navigate") writeLink({ action, targetId: frames[0]?.id ?? null, url: null, animation });
    else if (action === "back") writeLink({ action, targetId: null, url: null, animation });
    else writeLink({ action, targetId: null, url: link?.url ?? "", animation });
  };
  const frame = one?.type === "frame" ? one : null;
  const writeOverflow = (value: string) => {
    if (!canEdit || !frame) return;
    onPatch(frame.id, frameOverflowPatch(value));
  };
  const writeDevice = (value: string) => {
    if (!canEdit || !frame) return;
    onPatch(frame.id, frameDevicePatch(value));
  };

  return (
    <div className="text-[length:var(--cv-fs-13)]" data-testid="proto-panel" onKeyDown={(e) => e.stopPropagation()}>
      <div className="cv-sec">
        <div className="cv-sec-h">
          <span>Стартовый фрейм</span>
        </div>
        {frames.length ? (
          <select
            data-testid="proto-start"
            aria-label="Стартовый фрейм"
            className="w-full"
            disabled={!canEdit}
            value={startValue}
            onChange={(e) => writeStart(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <option value="">По порядку ({resolvedName})</option>
            {frames.map((f) => (
              <option key={f.id} value={f.id}>{f.name || "Фрейм"}</option>
            ))}
          </select>
        ) : (
          <p className="text-[length:var(--cv-fs-11)] text-muted">На странице нет фреймов.</p>
        )}
        <p className="mt-1 text-[length:var(--cv-fs-11)] text-muted">С него начнётся показ. На холсте он отмечен «Старт».</p>
      </div>
      {frame ? (
        <div className="cv-sec">
          <div className="cv-sec-h">
            <span>Показ</span>
          </div>
          <label className="grid gap-1 text-[length:var(--cv-fs-11)] text-muted">
            Прокрутка
            <select
              data-testid="proto-overflow"
              aria-label="Прокрутка"
              className="w-full"
              disabled={!canEdit}
              value={readFrameOverflow(frame.frameOverflow)}
              onChange={(e) => writeOverflow(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
            >
              {OVERFLOW.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          <label className="mt-1 grid gap-1 text-[length:var(--cv-fs-11)] text-muted">
            Устройство в показе
            <select
              data-testid="proto-device"
              aria-label="Устройство в показе"
              className="w-full"
              disabled={!canEdit}
              value={deviceChrome(frame.frameDevice).presetId ?? ""}
              onChange={(e) => writeDevice(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <option value="">Нет</option>
              {FRAME_PRESET_GROUPS.map((group) => (
                <optgroup key={group} label={group}>
                  {FRAME_PRESETS.filter((preset) => preset.group === group).map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <p className="mt-1 text-[length:var(--cv-fs-11)] text-muted">
            В показе содержимое за краем фрейма можно прокрутить. Устройство рисует корпус и не меняет размер.
          </p>
        </div>
      ) : null}
      <div className="cv-sec">
        <div className="cv-sec-h">
          <span>По клику</span>
        </div>
        {!one ? (
          <p className="text-[length:var(--cv-fs-11)] text-muted">Выделите один объект, чтобы задать переход.</p>
        ) : !canEdit && !link ? (
          <p className="text-[length:var(--cv-fs-11)] text-muted">Связи нет.</p>
        ) : (
          <>
            <select
              data-testid="proto-action"
              aria-label="Действие по клику"
              className="w-full"
              disabled={!canEdit}
              value={link?.action ?? ""}
              onChange={(e) => setAction(e.target.value as "" | ProtoAction)}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <option value="">Нет</option>
              <option value="navigate" disabled={!frames.length}>Перейти к фрейму</option>
              <option value="back">Назад</option>
              <option value="url">Открыть ссылку</option>
            </select>
            {link?.action === "navigate" ? (
              <select
                data-testid="proto-target"
                aria-label="Фрейм назначения"
                className="mt-1 w-full"
                disabled={!canEdit}
                value={link.targetId && frames.some((f) => f.id === link.targetId) ? link.targetId : ""}
                onChange={(e) => writeLink({ ...link, targetId: e.target.value || null })}
                onKeyDown={(e) => e.stopPropagation()}
              >
                {!link.targetId || frames.some((f) => f.id === link.targetId) ? null : <option value="">Фрейм не найден</option>}
                {frames.map((f) => (
                  <option key={f.id} value={f.id}>{f.name || "Фрейм"}</option>
                ))}
              </select>
            ) : null}
            {link?.action === "url" ? (
              <UrlField
                key={`${one.id}:${link.url ?? ""}`}
                value={link.url ?? ""}
                disabled={!canEdit}
                onCommit={(url) => writeLink({ ...link, url: url || null })}
              />
            ) : null}
            {link ? (
              <select
                data-testid="proto-animation"
                aria-label="Анимация"
                className="mt-1 w-full"
                disabled={!canEdit}
                value={link.animation}
                onChange={(e) => writeLink({ ...link, animation: e.target.value as ProtoAnimation })}
                onKeyDown={(e) => e.stopPropagation()}
              >
                {ANIMS.map((a) => (
                  <option key={a.id} value={a.id}>{a.label}</option>
                ))}
              </select>
            ) : null}
          </>
        )}
        <p className="mt-1 text-[length:var(--cv-fs-11)] text-muted">Стрелка к фрейму видна, пока открыта эта вкладка.</p>
      </div>
    </div>
  );
}
