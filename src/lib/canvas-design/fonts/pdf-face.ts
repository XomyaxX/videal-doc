import type { FontStyleName } from "./types";

export type PdfFaceStyle = "normal" | "bold" | "italic" | "bolditalic";

/** Дескриптор для воркера PDF: 400/700 → normal/bold/italic/bolditalic, остальные веса — полем weight. */
export function pdfDescriptor(face: { family: string; weight: number; style: FontStyleName; file: string }): {
  family: string;
  style: PdfFaceStyle;
  weight?: number;
  file: string;
} {
  const italic = face.style === "italic";
  const bold = face.weight >= 700;
  const style: PdfFaceStyle = italic ? (bold ? "bolditalic" : "italic") : bold ? "bold" : "normal";
  if (face.weight !== 400 && face.weight !== 700) return { family: face.family, style, weight: face.weight, file: face.file };
  return { family: face.family, style, file: face.file };
}
