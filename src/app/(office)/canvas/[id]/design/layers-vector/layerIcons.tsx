"use client";

/** Иконки типов слоёв (lucide, как остальные кнопки редактора). */
import {
  ArrowUpRight, Blend, Box, Circle, Component, Frame, Group, Hexagon, Image as ImageIcon,
  Minus, PenTool, Pentagon, Square, SquareDashed, Star, StickyNote, Spline, Type, VenetianMask,
} from "lucide-react";

const ICONS = {
  frame: Frame,
  group: Group,
  rect: Square,
  ellipse: Circle,
  line: Minus,
  arrow: ArrowUpRight,
  polygon: Pentagon,
  star: Star,
  vector: PenTool,
  text: Type,
  image: ImageIcon,
  sticky: StickyNote,
  connector: Spline,
  section: SquareDashed,
  component: Component,
  instance: Box,
  boolean: Blend,
  mask: VenetianMask,
  page: Square,
} as const;

export function layerIcon(type: string) {
  return ICONS[type as keyof typeof ICONS] ?? Hexagon;
}
