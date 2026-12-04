/**
 * Схема узлов «Холста» (engine=yjs). Канон — SCHEMA.md v0.2 §2/§2.1.
 * Это НОРМАЛИЗОВАННЫЕ типы, с которыми работает пакет. Сырые данные
 * снимка `Y.Doc.toJSON()` приводятся к ним в одном месте — `src/adapter.ts`.
 */
export const NODE_TYPES = [
    'page', 'frame', 'group', 'rect', 'ellipse', 'line', 'arrow', 'polygon', 'star',
    'vector', 'text', 'image', 'sticky', 'connector', 'section', 'component',
    'instance', 'boolean', 'mask',
];
//# sourceMappingURL=types.js.map