/**
 * Схема узлов «Холста» (engine=yjs). Канон — SCHEMA.md v0.2 §2/§2.1.
 * Это НОРМАЛИЗОВАННЫЕ типы, с которыми работает пакет. Сырые данные
 * снимка `Y.Doc.toJSON()` приводятся к ним в одном месте — `src/adapter.ts`.
 */
export type NodeType = 'page' | 'frame' | 'group' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'polygon' | 'star' | 'vector' | 'text' | 'image' | 'sticky' | 'connector' | 'section' | 'component' | 'instance' | 'boolean' | 'mask';
export declare const NODE_TYPES: readonly NodeType[];
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn' | 'hard-light' | 'soft-light' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity';
export interface Point {
    x: number;
    y: number;
}
export interface GradientStop {
    offset: number;
    color: string;
    opacity?: number;
}
export interface SolidPaint {
    type: 'solid';
    color: string;
    opacity?: number;
    visible?: boolean;
}
/** angle — градусы в семантике CSS linear-gradient: 180 = сверху вниз, 90 = слева направо. */
export interface GradientPaint {
    type: 'linear' | 'radial';
    stops: GradientStop[];
    angle?: number;
    /** radial: центр в долях box (0..1), по умолчанию {0.5, 0.5} (SCHEMA v1.1 §2.3 п.2) */
    center?: Point;
    /** radial: радиусы в долях w/h, по умолчанию {0.5, 0.5} — эллипс, вписанный в box */
    radius?: Point;
    opacity?: number;
    visible?: boolean;
}
export type ImageFit = 'fill' | 'fit' | 'crop' | 'tile';
export interface ImagePaint {
    type: 'image';
    assetId: string;
    fit: ImageFit;
    opacity?: number;
    visible?: boolean;
}
export type Paint = SolidPaint | GradientPaint | ImagePaint;
export interface Stroke {
    color: string;
    opacity?: number;
    width: number;
    align: 'inside' | 'center' | 'outside';
    dash?: number[];
    cap?: 'butt' | 'round' | 'square';
    join?: 'miter' | 'round' | 'bevel';
    visible?: boolean;
}
export interface Effect {
    type: 'drop-shadow' | 'inner-shadow' | 'layer-blur' | 'background-blur';
    x: number;
    y: number;
    blur: number;
    spread: number;
    color: string;
    opacity?: number;
    visible?: boolean;
}
export type ConstraintH = 'left' | 'right' | 'left-right' | 'center' | 'scale';
export type ConstraintV = 'top' | 'bottom' | 'top-bottom' | 'center' | 'scale';
export type Sizing = 'fixed' | 'hug' | 'fill';
export type MainAlign = 'start' | 'center' | 'end' | 'space-between';
export type CrossAlign = 'start' | 'center' | 'end' | 'stretch' | 'baseline';
export interface Layout {
    mode: 'none' | 'horizontal' | 'vertical';
    gap: number;
    /** top, right, bottom, left */
    padding: [number, number, number, number];
    align: {
        main: MainAlign;
        cross: CrossAlign;
    };
    wrap: boolean;
    sizing: {
        h: Sizing;
        v: Sizing;
    };
    /** ребёнок auto-layout вне потока (absolute) */
    absolute?: boolean;
}
export interface TextStyle {
    fontFamily: string;
    fontSize: number;
    fontWeight: number;
    italic: boolean;
    /** px или 'auto' (= 1.2 × fontSize) */
    lineHeight: number | 'auto';
    /** px */
    letterSpacing: number;
    align: 'left' | 'center' | 'right' | 'justify';
    color: string;
    decoration: 'none' | 'underline' | 'line-through';
    textCase: 'none' | 'upper' | 'lower' | 'title';
    /** Только базовый стиль узла (не в runs), SCHEMA v1.1 §2.3 п.12. По умолчанию 'top'. */
    verticalAlign: 'top' | 'middle' | 'bottom';
}
/** Ключи стиля, допустимые в runs / атрибутах Y.Text (всё, кроме verticalAlign). */
export type RunStyle = Partial<Omit<TextStyle, 'verticalAlign'>>;
/** Диапазон форматирования: индексы в UTF-16 code units, end — исключительно. */
export interface TextRun {
    start: number;
    end: number;
    style: RunStyle;
}
export type ArrowHead = 'none' | 'arrow' | 'triangle' | 'dot';
export interface ConnectorEnd {
    nodeId?: string;
    /** абсолютные координаты холста */
    point: Point;
    side?: 'top' | 'right' | 'bottom' | 'left' | 'auto';
}
export interface SceneNode {
    id: string;
    type: NodeType;
    parentId: string | null;
    index: string;
    name: string;
    visible: boolean;
    locked: boolean;
    x: number;
    y: number;
    w: number;
    h: number;
    /** градусы, по часовой, вокруг центра */
    rotation: number;
    opacity: number;
    blendMode: BlendMode;
    fills: Paint[];
    strokes: Stroke[];
    effects: Effect[];
    /** tl, tr, br, bl */
    cornerRadius: [number, number, number, number];
    constraints: {
        h: ConstraintH;
        v: ConstraintV;
    };
    layout: Layout;
    /** frame/component/instance/section: обрезать содержимое по рамке (по умолчанию true у frame) */
    clipContent: boolean;
    text?: string;
    style?: TextStyle;
    runs?: TextRun[];
    /** 'width' — авто-ширина (без переноса); 'height'|'fixed' — перенос по w (нужен measureText) */
    textAutoResize?: 'width' | 'height' | 'fixed';
    assetId?: string;
    /** image: вписывание картинки (канон имени — fit; imageFit — только алиас при чтении) */
    fit?: ImageFit;
    /** line/arrow/vector/polygon(произвольный): точки относительно узла */
    points?: Point[];
    closed?: boolean;
    /** vector: SVG path d в координатах узла */
    path?: string;
    fillRule?: 'nonzero' | 'evenodd';
    sides?: number;
    starPoints?: number;
    /** star: отношение внутреннего радиуса к внешнему (0..1) */
    innerRadius?: number;
    startHead?: ArrowHead;
    endHead?: ArrowHead;
    from?: ConnectorEnd;
    to?: ConnectorEnd;
    routing?: 'straight' | 'elbow' | 'curve';
    booleanOp?: 'union' | 'subtract' | 'intersect' | 'exclude';
    /** mask: тип маски первого ребёнка (по умолчанию alpha) */
    maskType?: 'alpha' | 'luminance';
    componentRef?: string;
    overrides?: unknown;
    variables?: Record<string, string>;
    prototype?: unknown;
}
/** Нормализованный документ. */
export interface SceneDoc {
    nodes: Record<string, SceneNode>;
}
/** Сырой документ: снимок Y.Doc `getMap('nodes').toJSON()` (обёрнутый в {nodes} или нет). */
export type RawDoc = {
    nodes: Record<string, unknown>;
} | Record<string, unknown>;
/** Синхронный резолвер ассетов для sceneToSvg. href — data: URI или URL. */
export type AssetResolver = (assetId: string) => {
    href: string;
    width?: number;
    height?: number;
} | null | undefined;
/** Асинхронный резолвер из SCHEMA.md §2.1 (интегратор: CanvasAsset → StoredFile). */
export type ResolvedAsset = {
    bytes: Uint8Array;
    mime: string;
    width: number;
    height: number;
};
/** Загрузчик ассета: синхронный или асинхронный (0.1.4+); null — ассета нет (плейсхолдер). */
export type ResolveAsset = (assetId: string) => Promise<ResolvedAsset | null> | ResolvedAsset | null;
/** Подмена font-family (например «Inter» → «Inter, DejaVu Sans»). */
export type FontResolver = (family: string, weight: number, italic: boolean) => string;
/** Измерение ширины строки (px) — для переноса текста. */
export type MeasureText = (text: string, style: TextStyle) => number;
//# sourceMappingURL=types.d.ts.map