/** Иконки нижнего дока. Отдельно от Toolbar.tsx (там css), чтобы проверять в node. */
import {
  ArrowUpRight, Braces, Circle, Code, FileUp, Frame, Hand, Hexagon, ImagePlus, MessageCircle, Minus, MousePointer2, Scaling,
  PenTool, Pencil, Puzzle, Redo2, Slice, Spline, Square, SquareDashed, Star, Type, Undo2,
  type LucideIcon,
} from "lucide-react";

export const TOOLBAR_ICONS: Record<string, LucideIcon> = {
  select: MousePointer2,
  hand: Hand,
  scale: Scaling,
  frame: Frame,
  section: SquareDashed,
  slice: Slice,
  rect: Square,
  ellipse: Circle,
  line: Minus,
  arrow: ArrowUpRight,
  polygon: Hexagon,
  star: Star,
  // волна 1: у пера — PenTool (перо с узлом), у карандаша — Pencil; раньше обе были карандашами
  pen: PenTool,
  pencil: Pencil,
  text: Type,
  textArc: Spline,
  image: ImagePlus,
  import: FileUp,
  undo: Undo2,
  redo: Redo2,
  actions: Braces,
  comment: MessageCircle,
  resources: Puzzle,
  dev: Code,
};
