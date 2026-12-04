export type FontCategory = "sans" | "serif" | "mono" | "display";
export type FontStyleName = "normal" | "italic";

export type FaceRec = {
  family: string;
  weight: number;
  style: FontStyleName;
  category: FontCategory;
  source: "org" | "builtin" | "bundled";
};

export type OrgFontDto = {
  id: string;
  family: string;
  style: FontStyleName;
  weight: number;
  format: string;
  size: number;
  sha256: string;
  category: string;
  uploadedById: string;
  createdAt: string;
  canDelete: boolean;
};
