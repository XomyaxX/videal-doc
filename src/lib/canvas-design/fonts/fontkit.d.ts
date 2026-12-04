declare module "fontkit" {
  export interface FontkitFace {
    familyName?: string;
    subfamilyName?: string;
    fullName?: string;
    postscriptName?: string;
    italicAngle?: number;
    numGlyphs?: number;
    hasGlyphForCodePoint?: (cp: number) => boolean;
    availableFeatures?: string[];
    variationAxes?: Record<string, { name?: string; min?: number; max?: number; default?: number }>;
    "OS/2"?: {
      usWeightClass?: number;
      sFamilyClass?: number;
      fsSelection?: { italic?: boolean; bold?: boolean; oblique?: boolean; regular?: boolean };
    };
  }
  export function create(buf: Buffer): FontkitFace;
}
