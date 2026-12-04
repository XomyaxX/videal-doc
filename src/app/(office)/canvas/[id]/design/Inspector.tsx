"use client";

/** Правая панель: свойства выделения (X/Y/W/H/поворот/радиус/прозрачность, заливки, обводки, текст) и экспорт. */
import { Eye, EyeOff, Minus, Plus } from "lucide-react";
import type { NodeData, Paint, StrokePaint, TextStyle } from "@/lib/canvas-ydoc";
import { isGifAssetMeta, useAssetMeta } from "@/lib/canvas-video-assets";
import { DEFAULT_TEXT_STYLE } from "@/lib/canvas-ydoc";
import { BgRemoveButton } from "./BgRemoveButton";
// [grok-A] begin
import { FlipButtons } from "./layers-vector/FlipButtons";
import { ShapeFields } from "./layers-vector/ShapeFields";
import { EllipseFields } from "./layers-vector/EllipseFields";
import { HeadFields } from "./layers-vector/HeadFields";
import { StrokeStyleFields } from "./layers-vector/StrokeStyleFields";
// [grok-A] end
// [grok-B] begin
import { NumberField } from "./NumberField";
import { isGradientPaint } from "@/lib/canvas-design/layout-system/gradient";
import { switchFill } from "@/lib/canvas-design/layout-system/image-fill";
import { displayedFills, textFillPatch } from "@/lib/canvas-design/layout-system/text-paint";
import { nodePanelTitle } from "@/lib/canvas-design/layout-system/panel-title";
import { AlignBar } from "./layout-system/AlignBar";
import { AppearanceBar } from "./layout-system/AppearanceBar";
import { FillStyleButton } from "./layout-system/FillStyleButton";
import { GradientFields } from "./layout-system/GradientFields";
import { LayoutExtras } from "./layout-system/LayoutExtras";
import { PageBackground } from "./layout-system/PageBackground";
import { StrokeSidesRow } from "./layout-system/StrokeSidesRow";
import { strokeWidthPatch, supportsSideStroke } from "@/lib/canvas-design/layout-system/stroke-sides";
import { PanelIcons } from "./layout-system/PanelIcons";
import { SizeLock } from "./layout-system/SizeLock";
import type { LayoutApi } from "./layout-system/api";
// [grok-B] end
// [grok-E] begin
import { TypePanel } from "./fonts/TypePanel";
// [grok-E] end
// [grok-F] begin
import { ImageEditButtons } from "./image-edit/ImageEditButtons";
import { ImageCropHint, ImageFitControls } from "./image-edit/ImageFitControls";
import { ImageAdjustControls } from "./image-edit/ImageAdjustControls";
import { ImageFillPanel } from "./image-edit/ImageFillPanel";
// [grok-F] end
// [grok-C] begin
import { ExportSection } from "./view-proto/ExportSection";
import { FramePresetField } from "./view-proto/FramePresetField";
import { devReadyPatch } from "@/lib/canvas-design/view-proto/editor-mode";
import { SectionFields } from "./view-proto/SectionFields";
import { LayoutGridSection } from "./view-proto/LayoutGridSection";
// [grok-C] end

function Num(props: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  testId?: string;
}) {
  return <NumberField {...props} />;
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="cv-sec">
      <div className="cv-sec-h">
        <span>{title}</span>
        {action}
      </div>
      {children}
    </div>
  );
}

function Color({ value, onChange, disabled, label }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string }) {
  return (
    <input
      type="color"
      aria-label={label}
      className="cv-swatch shrink-0 cursor-pointer p-0"
      value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value.toUpperCase())}
    />
  );
}

type Props = {
  nodes: NodeData[];
  canEdit: boolean;
  onPatch: (id: string, patch: Partial<NodeData>) => void;
  /** [grok-E] стиль текста: диапазон или весь узел, один шаг undo. */
  onTextStyle?: (id: string, patch: Partial<TextStyle>) => void;
  onExport: (kind: "png1" | "png2" | "svg" | "pdf") => void;
  exportLabel: string;
  canvasId: string;
  /** «Убрать фон»: актуальный assetId узла в документе (выделение к готовности могло смениться) */
  assetIdOf?: (id: string) => string | undefined;
  // [grok-A] begin — отражение у поля ∠, та же команда, что Shift+H / Shift+V
  onFlip?: (axis: "h" | "v") => void;
  // [grok-A] end
  // [grok-B] begin
  /** Панель потока B: мультивыделение, раскладка, компоненты, стили, эффекты. */
  layout?: LayoutApi;
  // [grok-B] end
  // [grok-F] begin
  onEditImage?: (id: string) => void;
  // [grok-F] end
};

export function Inspector({ nodes, canEdit, onPatch, onTextStyle, onExport, exportLabel, canvasId, assetIdOf, onFlip, layout, onEditImage }: Props) {
  const n = nodes.length === 1 ? nodes[0] : null;
  const ro = !canEdit;
  const assetMeta = useAssetMeta(n?.assetId);
  const isGif = !!n && ((n as NodeData & { assetKind?: string }).assetKind === "gif" || isGifAssetMeta(assetMeta));
  // [grok-C] begin
  const exportBox = (
    <>
      <LayoutGridSection nodes={nodes} canEdit={canEdit} onPatch={onPatch} />
      <ExportSection nodes={nodes} canEdit={canEdit} onPatch={onPatch} onQuick={onExport} exportLabel={exportLabel} />
    </>
  );
  // [grok-C] end

  if (!n) {
    return (
      <div className="text-[length:var(--cv-fs-13)]" data-testid="inspector">
        {nodes.length > 1 ? (
          <>
            {/* [grok-B] begin */}
            <Section title={`Выделено: ${nodes.length}`} action={<PanelIcons readOnly={ro} />}>
            {/* [grok-B] end */}
              <p className="text-[length:var(--cv-fs-11)] text-muted">Ctrl+G — сгруппировать, ]/[ — порядок, Del — удалить.</p>
            </Section>
            {/* [grok-B] begin */}
            {layout ? <LayoutExtras kind="multi" nodes={nodes} api={layout} /> : null}
            {/* [grok-B] end */}
          </>
        ) : (
          <Section title="Документ">
            <p className="text-[length:var(--cv-fs-11)] text-muted">Ничего не выделено. V — выделение, F — фрейм, Shift+S — секция, S — срез, R — прямоугольник, O — эллипс, L — линия, Shift+L — стрелка, T — текст, P — перо, Shift+P — карандаш, Y — многоугольник, H — рука, C — комментарии, Ctrl+K — действия, Shift+I — ресурсы и плагины.</p>
            {/* [grok-B] begin — фон текущей страницы */}
            {layout?.pageId ? <PageBackground page={layout.ix.byId[layout.pageId]} readOnly={ro} onPatch={onPatch} /> : null}
            {/* [grok-B] end */}
          </Section>
        )}
        {exportBox}
      </div>
    );
  }

  const patch = (p: Partial<NodeData>) => !ro && onPatch(n.id, p);
  // QA C-6: срез — своя панель: положение, размер и настройки экспорта, без заливок/обводок прямоугольника
  if (n.slice === true) {
    return (
      <div className="text-[length:var(--cv-fs-13)]" data-testid="inspector">
        <Section title={nodePanelTitle(n)} action={<PanelIcons readOnly={ro} type={n.type} />}>
          <div className="grid grid-cols-2 gap-1" data-testid="slice-props">
            <Num label="X" testId="insp-x" value={n.x} disabled={ro} onChange={(v) => patch({ x: v })} />
            <Num label="Y" testId="insp-y" value={n.y} disabled={ro} onChange={(v) => patch({ y: v })} />
            <SizeLock n={n} disabled={ro} onPatch={patch} />
          </div>
          <p className="mt-1 text-[length:var(--cv-fs-11)] text-muted">Срез — область экспорта. Рамка в файлы не попадает: экспортируется то, что под ней, ровно по её границам. Форматы и масштаб — в «Экспорт» ниже.</p>
        </Section>
        {exportBox}
      </div>
    );
  }
  const strokes = n.strokes ?? [];
  // [grok-B] begin — у текста без fills виден style.color; правка пишет оба
  const fillRows = n.type === "text" ? displayedFills(n) : (n.fills ?? []);
  const writeFills = (next: Paint[]) => {
    if (n.type === "text") patch(textFillPatch(n, next));
    else patch({ fills: next });
  };
  // [grok-B] end
  const setFill = (i: number, p: Paint) => writeFills(fillRows.map((f, j) => (j === i ? p : f)));
  const setStroke = (i: number, p: StrokePaint) => patch({ strokes: strokes.map((s, j) => (j === i ? p : s)) });
  const hasRadius = n.type === "rect" || n.type === "frame" || n.type === "image";
  const hasFills = n.type === "text" || !["line", "arrow", "group", "image"].includes(n.type);
  const cr = n.cornerRadius ?? [0, 0, 0, 0];

  return (
    <div className="text-[length:var(--cv-fs-13)]" data-testid="inspector">
      {/* [grok-B] begin */}
      <Section title={nodePanelTitle(n)} action={<PanelIcons readOnly={ro} type={n.type} />}>
      {/* [grok-B] end */}
        {/* [grok-B] begin */}
        {layout ? <AlignBar nodes={[n]} api={layout} embedded /> : null}
        {/* [grok-B] end */}
        <div className="grid grid-cols-2 gap-1">
          <Num label="X" testId="insp-x" value={n.x} disabled={ro} onChange={(v) => patch({ x: v })} />
          <Num label="Y" testId="insp-y" value={n.y} disabled={ro} onChange={(v) => patch({ y: v })} />
          {/* [grok-B] begin */}
          <SizeLock n={n} disabled={ro || n.type === "group"} onPatch={patch} />
          {/* [grok-B] end */}
          <div className="flex min-w-0 items-center gap-0.5">
            <div className="min-w-0 flex-1">
              <Num label="∠" testId="insp-rot" value={n.rotation || 0} min={-360} max={360} suffix="°" disabled={ro} onChange={(v) => patch({ rotation: v })} />
            </div>
            {/* [grok-A] begin */}
            {!ro && onFlip ? <FlipButtons onFlip={onFlip} /> : null}
            {/* [grok-A] end */}
          </div>
          {hasRadius ? (
            <Num label="◜" testId="insp-radius" value={cr[0]} min={0} disabled={ro} onChange={(v) => patch({ cornerRadius: [v, v, v, v] })} />
          ) : (
            <span />
          )}
        </div>
        {hasRadius ? (
          <div className="mt-1 grid grid-cols-4 gap-1" title="Скругление по углам: ↖ ↗ ↘ ↙">
            {(["↖", "↗", "↘", "↙"] as const).map((l, i) => (
              <Num
                key={l}
                label={l}
                value={cr[i]}
                min={0}
                disabled={ro}
                onChange={(v) => patch({ cornerRadius: cr.map((c, j) => (j === i ? v : c)) as [number, number, number, number] })}
              />
            ))}
          </div>
        ) : null}
        {/* [grok-B] begin */}
        {layout ? <AppearanceBar nodes={[n]} api={layout} /> : null}
        {/* [grok-B] end */}
        <div className="mt-1 grid grid-cols-2 gap-1">
          <Num label="%" testId="insp-opacity" value={Math.round((n.opacity ?? 1) * 100)} min={0} max={100} disabled={ro} onChange={(v) => patch({ opacity: v / 100 })} />
          {n.type === "frame" ? (
            <label className="flex items-center gap-1 text-[length:var(--cv-fs-11)] text-muted" title="Clip content" data-testid="insp-clip-content">
              <input type="checkbox" checked={n.clipContent !== false} disabled={ro} onChange={(e) => patch({ clipContent: e.target.checked })} />
              Обрезать содержимое
            </label>
          ) : null}
        </div>
        {/* [grok-A] begin — стороны/лучи и ratio, сетка Position не менялась */}
        <ShapeFields n={n} disabled={ro || n.locked === true} onPatch={patch} />
        <EllipseFields n={n} disabled={ro || n.locked === true} onPatch={patch} />
        <HeadFields n={n} disabled={ro || n.locked === true} onPatch={patch} />
        {/* [grok-A] end */}
        {/* [grok-C] begin */}
        {n.type === "frame" ? <FramePresetField w={n.w} h={n.h} disabled={ro} onSize={(w, h) => patch({ w, h })} /> : null}
        {n.type === "section" ? (
          <SectionFields
            name={n.name}
            color={n.sectionColor}
            ready={n.devReady}
            disabled={ro}
            onName={(name) => patch({ name })}
            onColor={(sectionColor) => patch({ sectionColor })}
            onReady={(on) => patch(devReadyPatch(on))}
          />
        ) : null}
        {/* [grok-C] end */}
      </Section>

      {n.type === "text" ? (
        <Section title="Текст">
          {/* [grok-E] begin */}
          <TypePanel
            canvasId={canvasId}
            node={n}
            readOnly={ro}
            onPatch={patch}
            onStyle={(p) => (onTextStyle ? onTextStyle(n.id, p) : patch({ style: { ...DEFAULT_TEXT_STYLE, ...(n.style ?? {}), ...p } }))}
          />
          {/* [grok-E] end */}
        </Section>
      ) : null}

      {n.type === "image" ? (
        <Section title="Фото">
          {isGif ? (
            <label className="mb-1 flex items-center gap-1 text-[length:var(--cv-fs-11)] text-muted" data-testid="insp-gif-animate">
              <input type="checkbox" checked={n.gifAnimate !== false} disabled={ro} onChange={(e) => patch({ gifAnimate: e.target.checked })} />
              Анимация
            </label>
          ) : null}
          <div className="flex items-center gap-1">
            <select className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]" value={(n.fit as string) ?? "fill"} disabled={ro} onChange={(e) => patch({ fit: e.target.value as NodeData["fit"] })} aria-label="Вписать">
              <option value="fill">Заполнить</option>
              <option value="fit">Вписать</option>
              {/* [grok-F] begin */}
              <option value="crop">Обрезать</option>
              <option value="tile">Плитка</option>
              {/* [grok-F] end */}
            </select>
            {n.assetId ? (
              <a className="text-[length:var(--cv-fs-12)] text-navy underline" data-testid="image-original" href={`/api/canvas/${canvasId}/assets/${n.assetId}?original=1`} target="_blank" rel="noreferrer">
                Оригинал
              </a>
            ) : null}
          </div>
          <BgRemoveButton canvasId={canvasId} node={n} readOnly={ro} onPatch={onPatch} currentAssetId={() => (assetIdOf ? assetIdOf(n.id) : n.assetId)} />
          {/* [grok-F] begin */}
          <ImageEditButtons node={n} readOnly={ro} canvasId={canvasId} onEdit={() => onEditImage?.(n.id)} onReset={(patch) => onPatch(n.id, patch)} />
          <ImageFitControls node={n} readOnly={ro} onPatch={(patch) => onPatch(n.id, patch)} />
          <ImageCropHint node={n} />
          <ImageAdjustControls node={n} readOnly={ro} onPatch={(patch) => onPatch(n.id, patch)} />
          {/* [grok-F] end */}
        </Section>
      ) : null}

      {hasFills ? (
        <Section
          title="Заливка"
          action={
            !ro ? (
              <span className="flex items-center">
                {/* [grok-B] begin */}
                {layout ? <FillStyleButton node={n} api={layout} /> : null}
                {/* [grok-B] end */}
                <button type="button" aria-label="Добавить заливку" data-testid="fill-add" onClick={() => writeFills([...fillRows, { type: "solid", color: "#D9D9D9" }])}>
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </span>
            ) : null
          }
        >
          {fillRows.map((f, i) => (
            <div key={i} className="mb-1 flex flex-wrap items-center gap-1" data-testid="fill-row">
              <select
                className="rounded border border-line px-0.5 py-0 text-[length:var(--cv-fs-11)]"
                value={f.type}
                disabled={ro}
                aria-label="Тип заливки"
                onChange={(e) => setFill(i, switchFill(f, e.target.value))}
              >
                <option value="solid">Цвет</option>
                <option value="linear">Линейный</option>
                <option value="radial">Радиальный</option>
                <option value="angular">Угловой</option>
                <option value="diamond">Ромб</option>
                {/* [grok-B] begin */}
                <option value="image">Картинка</option>
                {/* [grok-B] end */}
              </select>
              {f.type === "solid" ? <Color label="Цвет заливки" value={f.color} disabled={ro} onChange={(v) => setFill(i, { ...f, color: v })} /> : null}
              {isGradientPaint(f) ? (
                <>
                  <Color label="Начало" value={f.stops[0]?.color ?? "#000000"} disabled={ro} onChange={(v) => setFill(i, { ...f, stops: [{ ...(f.stops[0] ?? { offset: 0 }), color: v }, ...f.stops.slice(1)] })} />
                  <Color
                    label="Конец"
                    value={f.stops[f.stops.length - 1]?.color ?? "#FFFFFF"}
                    disabled={ro}
                    onChange={(v) => setFill(i, { ...f, stops: [...f.stops.slice(0, -1), { ...(f.stops[f.stops.length - 1] ?? { offset: 1 }), color: v }] })}
                  />
                  {f.type === "linear" || f.type === "angular" ? (
                    <span className="w-14">
                      <Num label="∠" value={f.angle ?? 180} min={-360} max={360} disabled={ro} onChange={(v) => setFill(i, { ...f, angle: v })} />
                    </span>
                  ) : (
                    <GradientFields paint={f} disabled={ro} onChange={(next) => setFill(i, next)} />
                  )}
                </>
              ) : null}
              {f.type === "solid" || isGradientPaint(f) || f.type === "image" ? (
                <span className="w-14">
                  <Num label="%" value={Math.round((f.opacity ?? 1) * 100)} min={0} max={100} disabled={ro} onChange={(v) => setFill(i, { ...f, opacity: v / 100 })} />
                </span>
              ) : null /* [grok-B]+[grok-F]: подпись картинки — в ImageFillPanel ниже */}
              {!ro ? (
                <>
                  <button type="button" aria-label="Скрыть/показать заливку" onClick={() => setFill(i, { ...f, visible: f.visible === false })}>
                    {f.visible === false ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  </button>
                  <button type="button" aria-label="Удалить заливку" onClick={() => writeFills(fillRows.filter((_, j) => j !== i))}>
                    <Minus className="h-3 w-3" />
                  </button>
                </>
              ) : null}
              {/* [grok-F] begin */}
              {f.type === "image" ? (
                <ImageFillPanel node={n} index={i} readOnly={ro} canvasId={canvasId} onPatch={(patch) => onPatch(n.id, patch)} />
              ) : null}
              {/* [grok-F] end */}
            </div>
          ))}
        </Section>
      ) : null}

      {n.type !== "group" ? (
        <Section
          title="Обводка"
          action={
            !ro ? (
              <button type="button" aria-label="Добавить обводку" data-testid="stroke-add" onClick={() => patch({ strokes: [...strokes, { color: "#111111", width: 1, align: n.type === "line" || n.type === "text" ? "center" : "inside" }] })}>
                <Plus className="h-3.5 w-3.5" />
              </button>
            ) : null
          }
        >
          {strokes.map((s, i) => (
            <div key={i} className="mb-1 flex flex-wrap items-center gap-1" data-testid="stroke-row">
              <Color label="Цвет обводки" value={s.color} disabled={ro} onChange={(v) => setStroke(i, { ...s, color: v })} />
              <span className="w-12">
                <Num label="px" value={s.width} min={0} max={500} disabled={ro} onChange={(v) => setStroke(i, strokeWidthPatch(s, v))} />
              </span>
              <select className="rounded border border-line px-0.5 py-0 text-[length:var(--cv-fs-11)]" value={s.align} disabled={ro} aria-label="Положение обводки" onChange={(e) => setStroke(i, { ...s, align: e.target.value as StrokePaint["align"] })}>
                <option value="inside">Внутри</option>
                <option value="center">По центру</option>
                <option value="outside">Снаружи</option>
              </select>
              {!ro ? (
                <button type="button" aria-label="Удалить обводку" onClick={() => patch({ strokes: strokes.filter((_, j) => j !== i) })}>
                  <Minus className="h-3 w-3" />
                </button>
              ) : null}
              {/* [grok-B] begin — обводка по сторонам у прямоугольника и фрейма */}
              {supportsSideStroke(n.type) ? <StrokeSidesRow stroke={s} readOnly={ro} onChange={(next) => setStroke(i, next)} /> : null}
              {/* [grok-B] end */}
            </div>
          ))}
          {/* [grok-A] begin — штрих, конец и стык; ряды цвета и толщины не менялись */}
          <StrokeStyleFields n={n} strokes={strokes} disabled={ro || n.locked === true} onPatch={patch} />
          {/* [grok-A] end */}
        </Section>
      ) : null}
      {/* [grok-B] begin */}
      {layout ? <LayoutExtras kind="single" nodes={[n]} api={layout} /> : null}
      {/* [grok-B] end */}
      {exportBox}
    </div>
  );
}
