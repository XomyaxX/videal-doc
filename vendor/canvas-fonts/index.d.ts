export interface FontEntry {
  family: string; weight: number; style: 'normal' | 'italic'; ttf: string; woff2: string;
  sha256: { ttf: string; woff2: string }; bytes: { ttf: number; woff2: number };
  woff2Origin: 'official' | 'woff2-compressed-unmodified'; postscriptName: string; fontVersion: string; glyphs: number;
  license: string; licenseFile: string;
}
export interface FamilyEntry { family: string; dir: string; version: string; source: string; released: string; license: string; licenseFile: string; weights: number[]; italic: boolean }
export interface FontsManifest {
  format: 'videal-canvas/fonts@1'; fallback: string; families: FamilyEntry[]; fonts: FontEntry[];
  totals: { ttfBytes: number; woff2Bytes: number; files: number }; budget: { ttfBytes: number; woff2Bytes: number }; phrase: string;
}
export declare const fontsRoot: string;
export declare const FALLBACK_FAMILY: 'DejaVu Sans';
export declare function manifest(): FontsManifest;
export declare function families(): string[];
export declare function findFamily(name: string): string | null;
export declare function resolveFamily(name: string): { family: string; fallback: boolean; warning: string | null };
export declare function ttfFiles(o?: { families?: string[] }): string[];
/** style — ключ jsPDF: 'normal' | 'bold' | 'italic' | 'bolditalic' | '500normal' | '600italic' …; в PdfFont export-import ≤0.1.3 тип уже — приведите `as never`/`as PdfFont[]` (см. INTEGRATION). */
/** Для exportPdf({ fonts }) export-import ≥ 0.1.4: по элементу на начертание, промежуточные веса — через `weight`. */
export declare function pdfFonts(o?: { families?: string[] }): { family: string; style: 'normal' | 'bold' | 'italic' | 'bolditalic'; weight: number; data: Uint8Array; fileName: string; face: { weight: number; style: 'normal' | 'italic' } }[];
export declare function jsPdfStyleKey(weight: number, italic: boolean): string;
export declare function matchFace(faces: FontEntry[], weight: number, italic: boolean): FontEntry | null;
export declare const woff2Dir: string;
export declare const cssFile: string;
