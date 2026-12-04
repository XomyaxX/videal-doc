"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

import { THEME_KEY, rootElement, rootHasClass } from "@/lib/theme";

type Theme = "light" | "dark";

function apply(t: Theme) {
  const d = rootElement();
  if (!d?.classList) return;
  d.classList.toggle("dark", t === "dark");
  d.style.colorScheme = t;
}

export function ThemeToggle({ className = "", withLabel = false }: { className?: string; withLabel?: boolean }) {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(rootHasClass("dark") ? "dark" : "light");
    // Пока пользователь не выбрал явно — следуем системной теме.
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => {
      let saved: string | null = null;
      try { saved = localStorage.getItem(THEME_KEY); } catch {}
      if (saved === "light" || saved === "dark") return;
      const t: Theme = e.matches ? "dark" : "light";
      apply(t);
      setTheme(t);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    apply(next);
    setTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch {}
    document.cookie = `${THEME_KEY}=${next}; path=/; max-age=31536000; samesite=lax`;
  };

  const isDark = theme === "dark";
  const label = isDark ? "Светлая тема" : "Тёмная тема";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={className}
      suppressHydrationWarning
    >
      {isDark ? <Sun size={withLabel ? 16 : 20} /> : <Moon size={withLabel ? 16 : 20} />}
      {withLabel ? <span>{theme === null ? "Тема" : label}</span> : null}
    </button>
  );
}
