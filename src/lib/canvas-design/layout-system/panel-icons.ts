/**
 * Иконки заголовка инспектора. У текста — ссылка, варианты и компонент.
 * У остальных — привязка, авто-раскладка и компонент, как у прямоугольника.
 */
export type JumpId = "inspector-constraints" | "inspector-layout" | "inspector-styles" | "inspector-variants" | "inspector-component";
export type HeaderJump = { id: JumpId; fallback?: JumpId; label: string };

const SHAPE: HeaderJump[] = [
  { id: "inspector-constraints", label: "Привязка" },
  { id: "inspector-layout", label: "Авто-раскладка" },
  { id: "inspector-component", label: "Компонент" },
];

const TEXT: HeaderJump[] = [
  { id: "inspector-styles", label: "Ссылка" },
  { id: "inspector-variants", fallback: "inspector-component", label: "Варианты" },
  { id: "inspector-component", label: "Компонент" },
];

export function headerJumps(type: string | undefined): HeaderJump[] {
  return type === "text" ? TEXT : SHAPE;
}
