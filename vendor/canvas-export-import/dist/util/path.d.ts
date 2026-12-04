import { type Matrix } from './matrix.js';
/** Нормализованный сегмент: только абсолютные M, L, C, Q, Z. */
export type Seg = {
    c: 'M' | 'L';
    x: number;
    y: number;
} | {
    c: 'C';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    x: number;
    y: number;
} | {
    c: 'Q';
    x1: number;
    y1: number;
    x: number;
    y: number;
} | {
    c: 'Z';
};
/** Разбор SVG path d → нормализованные абсолютные сегменты (M/L/C/Q/Z). */
export declare function parsePath(d: string): Seg[];
export declare function transformSegs(segs: Seg[], m: Matrix): Seg[];
export declare function serializePath(segs: Seg[], digits?: number): string;
export interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** Точная габаритная рамка нормализованного пути. */
export declare function segsBBox(segs: Seg[]): Box | null;
/** Удобство: transform произвольного d матрицей → новый d (дуги → кубики). */
export declare function transformPathD(d: string, m: Matrix): string;
//# sourceMappingURL=path.d.ts.map