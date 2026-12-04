/**
 * Правка переменной цвета или числа в режиме «Светлая» или «Тёмная».
 * Мусор не пишется. Число — 0…500. Цвет — #RRGGBB.
 */
import type { DesignVariable } from "./styles";

function hex6(color: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}

export function setVariableMode(v: DesignVariable, mode: "light" | "dark", raw: string | number): DesignVariable | null {
  if (v.kind === "color") {
    const hex = hex6(String(raw));
    if (!hex) return null;
    return { ...v, [mode]: hex };
  }
  const num = typeof raw === "number" ? raw : Number(String(raw).trim().replace(",", "."));
  if (!Number.isFinite(num)) return null;
  return { ...v, [mode]: Math.max(0, Math.min(500, Math.round(num * 100) / 100)) };
}

export function renameVariable(v: DesignVariable, name: string): DesignVariable | null {
  const next = name.trim();
  if (!next || next === v.name) return null;
  return { ...v, name: next };
}
