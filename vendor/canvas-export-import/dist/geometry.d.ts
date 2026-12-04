import type { Point, SceneDoc, SceneNode } from './types.js';
import { type Matrix } from './util/matrix.js';
import { type Box } from './util/path.js';
/** Матрица узла в системе родителя: translate(x,y) · rotate(rotation вокруг центра). */
export declare function localMatrix(n: SceneNode): Matrix;
/** Абсолютная матрица (в координатах холста). page не смещает. */
export declare function absoluteMatrix(doc: SceneDoc, id: string): Matrix;
export declare function parentMatrix(doc: SceneDoc, n: SceneNode): Matrix;
export declare function transformBox(m: Matrix, b: Box): Box;
/** Абсолютная габаритная рамка узла (AABB с учётом поворотов), без эффектов. */
export declare function absoluteBox(doc: SceneDoc, id: string): Box;
export declare function unionBoxes(bs: Box[]): Box | null;
/** Прямоугольник со скруглениями [tl,tr,br,bl] как path d (радиусы ограничиваются как в CSS). */
export declare function roundedRectPath(x: number, y: number, w: number, h: number, r: [number, number, number, number]): string;
export declare function ellipsePath(x: number, y: number, w: number, h: number): string;
/** Вершины правильного многоугольника/звезды, вписанного в w×h (первая вершина — сверху). */
export declare function polygonPoints(n: SceneNode): Point[];
export declare function pointsPath(pts: Point[], closed: boolean): string;
/**
 * Геометрия «фигуры» узла в его локальных координатах (для fills/strokes, булевых, масок, inspect).
 * Возвращает null, если у узла нет собственной формы (group, text, connector…).
 */
export declare function shapePath(n: SceneNode): string | null;
/** Точная рамка геометрии пути (для иконок/вектора). */
export declare function pathBox(d: string, m?: Matrix): Box | null;
//# sourceMappingURL=geometry.d.ts.map