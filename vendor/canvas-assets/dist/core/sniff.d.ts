/**
 * Определение типа по магическим байтам (расширение и заявленный MIME — только подсказка).
 * Изоморфно: без Node-API, работает и в браузере.
 */
export type MediaKind = 'image' | 'svg' | 'gif' | 'heic' | 'video';
export interface SniffResult {
    /** Канонический MIME по содержимому; null — не распознано. */
    mime: string | null;
    /** Класс для конвейера; null — не поддерживается конвейером (в т.ч. AVIF, Matroska, HTML). MOV (qt) — kind video. */
    kind: MediaKind | null;
    /** Каноническое расширение для сохранения ('.jpg', '.png' …). */
    ext: string | null;
    /** Расширение имени не совпадает с содержимым (например JPEG в «photo.png»). Тип берётся по содержимому. */
    extMismatch: boolean;
}
/** Текст SVG: BOM (UTF-8/UTF-16), пробелы, <?xml ?>, комментарии, DOCTYPE — затем <svg. */
export declare function looksLikeSvg(b: Uint8Array): boolean;
/**
 * sniffMedia(buf, name) — тип по магическим байтам. SVG определяется по тексту и окончательно
 * принимается только после sanitizeSvg (BRIEF).
 */
export declare function sniffMedia(buf: Uint8Array, name?: string): SniffResult;
/** Безопасное имя файла с каноническим расширением по содержимому: «photo.png» (JPEG) → «photo.jpg». */
export declare function canonicalName(name: string, mime: string, fallback?: string): string;
//# sourceMappingURL=sniff.d.ts.map