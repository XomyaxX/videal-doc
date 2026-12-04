/** Аффинная матрица SVG [a b c d e f]: x' = a x + c y + e, y' = b x + d y + f */
export type Matrix = [number, number, number, number, number, number];
export declare const IDENTITY: Matrix;
export declare function multiply(m: Matrix, n: Matrix): Matrix;
export declare const translate: (x: number, y: number) => Matrix;
export declare const scale: (sx: number, sy?: number) => Matrix;
export declare function rotate(deg: number, cx?: number, cy?: number): Matrix;
export declare function skewX(deg: number): Matrix;
export declare function skewY(deg: number): Matrix;
export declare function invert(m: Matrix): Matrix;
export declare function apply(m: Matrix, x: number, y: number): {
    x: number;
    y: number;
};
export declare const det: (m: Matrix) => number;
export declare const isAxisAligned: (m: Matrix, eps?: number) => boolean;
/** Разбор атрибута transform SVG. */
export declare function parseTransform(s: string | undefined | null): Matrix;
/** Разложение на translate·rotate·scale (без skew) — для текста при импорте. */
export declare function decompose(m: Matrix): {
    tx: number;
    ty: number;
    rotation: number;
    sx: number;
    sy: number;
};
//# sourceMappingURL=matrix.d.ts.map