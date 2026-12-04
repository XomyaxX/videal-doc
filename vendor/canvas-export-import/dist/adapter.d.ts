/**
 * ЕДИНСТВЕННОЕ место маппинга «снимок Y.Doc ⇄ типы пакета» (SCHEMA.md v1.1 §2, §2.1, §2.2, §2.3).
 * Если схема в CRM поменяется — правьте этот файл (и тест test/adapter.test.ts).
 *
 * Правила:
 *  - неизвестные поля пропускаются без ошибки;
 *  - отсутствующие поля получают значения по умолчанию (DEFAULTS ниже);
 *  - принимаются распространённые синонимы (width/height, fontStyle:'italic', '#RRGGBBAA', padding числом и т.п.).
 */
import type { Effect, Layout, NodeType, Paint, Point, RawDoc, RunStyle, SceneDoc, SceneNode, Stroke, TextRun, TextStyle } from './types.js';
export declare const DEFAULT_TEXT_STYLE: TextStyle;
/** Типы с текстом в Y.Text (SCHEMA §2.2 Q1): подпись стрелки/коннектора — тот же `text`. */
export declare const TEXT_NODE_TYPES: ReadonlySet<NodeType>;
/** Цвет текста по умолчанию у sticky и подписей (SCHEMA v1.1 §2.3 п.16). */
export declare const LABEL_TEXT_COLOR = "#1E1E1E";
export declare const STICKY_DEFAULT_SIZE = 240;
export declare const DEFAULT_LAYOUT: Layout;
export declare const STICKY_DEFAULT_FILL = "#FFE27A";
export declare const STICKY_PADDING = 16;
export declare const STAR_DEFAULT_INNER = 0.382;
/** '#RRGGBBAA' / rgba() → { hex '#RRGGBB', alpha } */
export declare function splitColor(v: unknown, fallback?: string): {
    hex: string;
    alpha: number;
};
export declare function normPaint(v: unknown): Paint | null;
export declare function normStroke(v: unknown): Stroke | null;
export declare function normEffect(v: unknown): Effect | null;
export declare function normCorner(v: unknown): [number, number, number, number];
/** padding: число | [v,h] | [t,r,b,l] | {t,r,b,l} | {top,right,bottom,left} → [t,r,b,l] */
export declare function normPadding(v: unknown): [number, number, number, number];
/**
 * layout.align:
 *  - объект { main, cross } (предпочтительно), синонимы min/max/left/top…;
 *  - строка 'space-between' | 'start' | 'center' | 'end' — применяется к main и cross;
 *  - строка «9-сетки» Figma: 'top-left' … 'bottom-right' (вертикаль-горизонталь), маппится с учётом направления.
 */
export declare function normAlign(v: unknown, mode: Layout['mode']): Layout['align'];
export declare function normLayout(v: unknown): Layout;
export declare function normTextStyle(v: unknown, fallbackColor?: string, fallback?: Partial<TextStyle>): TextStyle;
/**
 * Partial<style> для runs и атрибутов Y.Text: оставляем только явно заданные ключи (в т.ч. italic:false,
 * decoration:'none'). Канон — ключи TextStyle (как formatText в modules/realtime); Quill-ключи
 * bold/italic/underline/strike — только алиасы при чтении. verticalAlign в runs не бывает (§2.3 п.12).
 */
export declare function normPartialStyle(v: unknown): RunStyle;
export declare function normPoints(v: unknown): Point[] | undefined;
/** Символ-заместитель встраивания (не-строковый insert Y.Text) в `text`: держит индексы как в Y.Text. */
export declare const EMBED_CHAR = "\uFFFC";
/**
 * Y.Text.toDelta() → { text, runs } (SCHEMA §2.2 Q1, §2.3 п.17).
 *  - атрибуты — ключи Partial<style> (как formatText в modules/realtime), через normPartialStyle;
 *    Quill-ключи (bold/underline/strike) — алиасы;
 *  - индексы — UTF-16 code units, end исключительно; не-строковый insert (embed) имеет длину 1
 *    и попадает в text как U+FFFC (при отрисовке пропускается);
 *  - соседние runs с одинаковым стилем склеиваются (как textRuns в realtime).
 */
export declare function deltaToRuns(delta: unknown[]): {
    text: string;
    runs: TextRun[];
};
/** Сырой узел → SceneNode. */
export declare function normalizeNode(raw: unknown, idHint?: string): SceneNode;
/** Снимок документа (`{nodes}` или сразу `Record<id, Node>`) → SceneDoc. Повторная нормализация идемпотентна. */
export declare function normalizeDoc(raw: RawDoc | SceneDoc): SceneDoc;
/** Лексикографическое сравнение fractional index (по кодовым единицам, не localeCompare). */
export declare function compareIndex(a: SceneNode, b: SceneNode): number;
/** Дети по порядку отрисовки (первый — нижний). parentId=null → корни. */
export declare function childrenOf(doc: SceneDoc, parentId: string | null): SceneNode[];
/** Заготовка узла с умолчаниями — для импортёров. */
export declare function createNode(p: Partial<SceneNode> & {
    id: string;
    type: NodeType;
}): SceneNode;
/**
 * Обратный маппинг SceneNode → plain-поля для `Y.Map` узла (SCHEMA v1.1 §2.1/§2.3, только канонические имена:
 * `fit`, `booleanOp`, `layout.align {main, cross}` …).
 *
 * ВНИМАНИЕ: только для НОВЫХ узлов (импорт SVG/PDF, createNode). normalizeNode отбрасывает поля, которых
 * пакет не знает, поэтому `toRawNode(normalizeNode(x))` теряет неизвестные поля x — не используйте его
 * для перезаписи существующих узлов документа.
 *
 * `text` и `runs` сюда НЕ попадают: возьмите их из `toRawNodeParts` и запишите в Y.Text
 * (`applyRunsToYText` / `runsToDelta`).
 */
export declare function toRawNode(n: SceneNode): Record<string, unknown>;
/** Поля для Y.Map + отдельно текст и runs для Y.Text (у типов с текстом, TEXT_NODE_TYPES). */
export declare function toRawNodeParts(n: SceneNode): {
    fields: Record<string, unknown>;
    text?: {
        text: string;
        runs: TextRun[];
    };
};
/** Атрибуты для Y.Text.format/insert из стиля run (канонические ключи Partial<style>, без verticalAlign). */
export declare function runStyleToAttrs(style: RunStyle): Record<string, unknown>;
/** text + runs → дельта Y.Text ([{insert, attributes?}]) для `ytext.applyDelta(...)`. Перекрытия: поздний run сильнее. */
export declare function runsToDelta(text: string, runs?: TextRun[]): {
    insert: string;
    attributes?: Record<string, unknown>;
}[];
/** Минимальный интерфейс Y.Text (пакет не зависит от yjs). */
export interface YTextLike {
    readonly length: number;
    insert(index: number, text: string, attributes?: Record<string, unknown>): void;
    format(index: number, length: number, attributes: Record<string, unknown>): void;
}
/**
 * Записать text + runs в (пустой или очищаемый вызывающим) Y.Text: insert всего текста, затем
 * format по каждому run с ключами Partial<style> — совместимо с formatText(doc, id, start, end, style)
 * из modules/realtime. Вызывайте внутри doc.transact(). `at` — позиция вставки (по умолчанию конец).
 * Граница run внутри суррогатной пары (эмодзи) расширяется до целого символа.
 */
export declare function applyRunsToYText(t: YTextLike, text: string, runs?: TextRun[], at?: number): void;
/**
 * i-й валидный ключ fractional-indexing по порядку: 'a0', 'a1', … 'a9', 'aA' … (генерация 0..i — O(i)).
 * Для набора соседей лучше indexKeys(n) — один вызов generateNKeysBetween.
 */
export declare function indexAt(i: number): string;
/** n валидных возрастающих ключей между after и before (null — край). */
export declare function indexKeys(n: number, after?: string | null, before?: string | null): string[];
//# sourceMappingURL=adapter.d.ts.map