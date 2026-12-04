/** У culori нет своих типов. Модуль объявлен только для функций, которые зовёт плагин контраста. */
declare module "culori" {
  export type CuloriColor = { mode?: string; alpha?: number; r?: number; g?: number; b?: number; [channel: string]: number | string | undefined };

  export function wcagContrast(a: string | CuloriColor, b: string | CuloriColor): number;
  export function formatHex(color: string | CuloriColor): string | undefined;
  export function converter(mode: "rgb"): (color: string | CuloriColor) => (CuloriColor & { r: number; g: number; b: number }) | undefined;
  export function converter(mode: string): (color: string | CuloriColor) => CuloriColor | undefined;
  export function interpolate(colors: Array<string | CuloriColor>, mode?: string): (t: number) => CuloriColor;
}
