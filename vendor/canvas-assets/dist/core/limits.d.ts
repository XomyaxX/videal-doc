/** Лимиты конвейера, байты/пиксели. Один источник для сервера и UI (`GET /api/canvas/limits`). */
export interface AssetLimits {
    /** Фото JPEG/PNG/WebP/GIF. Env CANVAS_MAX_IMAGE_MB. По умолчанию 25 МБ (задача SEO 10.11; см. INTEGRATION «Открытые вопросы» №1). */
    imageBytes: number;
    /** HEIC-вход (серверный фоллбэк и браузер). По умолчанию = imageBytes (`CANVAS_MAX_IMAGE_MB`, 25 МБ — BRIEF, изменение 22:53); отдельно — env CANVAS_MAX_HEIC_MB. */
    heicBytes: number;
    /** SVG-текст. По умолчанию = imageBytes (`CANVAS_MAX_IMAGE_MB`, 25 МБ — BRIEF, изменение 22:53); отдельно — env CANVAS_MAX_SVG_MB. */
    svgBytes: number;
    /** Видео MP4/WebM. Env CANVAS_MAX_VIDEO_MB. По умолчанию 15 МБ (PLAN §9.5, открытый вопрос владельцу №7). */
    videoBytes: number;
    /** Постер видео (PNG от браузера). */
    posterBytes: number;
    /** Защита памяти: максимум пикселей декодируемой картинки (ширина×высота). */
    maxPixels: number;
    /** SVG: максимальная глубина вложенности и число элементов. */
    svgMaxDepth: number;
    svgMaxNodes: number;
}
export declare const DEFAULT_LIMITS: Readonly<AssetLimits>;
/** Лимиты из env (CANVAS_MAX_IMAGE_MB, CANVAS_MAX_HEIC_MB, CANVAS_MAX_SVG_MB, CANVAS_MAX_VIDEO_MB) поверх умолчаний. */
export declare function limitsFromEnv(env?: Record<string, string | undefined>, base?: Partial<AssetLimits>): AssetLimits;
export declare const resolveLimits: (l?: Partial<AssetLimits>) => AssetLimits;
declare const WHAT: Record<string, string>;
/** Бросает AssetError TOO_LARGE (413) с русским текстом «Фото больше 25 МБ». */
export declare function assertSize(bytes: number, limit: number, kind?: keyof typeof WHAT | string): void;
/** Ответ для `GET /api/canvas/limits` (UI показывает эти значения вместо захардкоженных «15 МБ»). */
export declare function limitsForClient(l: AssetLimits, accept?: {
    gif?: boolean;
    heic?: boolean;
    svg?: boolean;
    video?: boolean;
}): {
    imageBytes: number;
    heicBytes: number;
    svgBytes: number;
    videoBytes: number;
    imageMb: number;
    heicMb: number;
    svgMb: number;
    videoMb: number;
    accept: {
        mimes: string[];
        extensions: string[];
        inputAccept: string;
        hint: string;
    };
};
export interface AcceptFlags {
    gif?: boolean;
    heic?: boolean;
    svg?: boolean;
    video?: boolean;
}
/**
 * Типы по умолчанию: GIF, HEIC (решение SEO 22:52, libheif-js), SVG (санитайз) — включены;
 * видео — выключено до решения владельца по лимиту (PLAN §9.11 №7), включается флагом.
 */
export declare const DEFAULT_ACCEPT: Readonly<Required<AcceptFlags>>;
/** Единый список типов для `<input accept>` и сервера. */
export declare function acceptList(f?: AcceptFlags): {
    mimes: string[];
    extensions: string[];
    inputAccept: string;
    hint: string;
};
export {};
//# sourceMappingURL=limits.d.ts.map