"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui";
import {
  DENSITY_KEY,
  HOME_DONE_KEY,
  HOME_KEY,
  HOME_OPTIONS,
  MOTION_KEY,
  readThemeMode,
  saveThemeMode,
  toggleRootClass,
  type ThemeMode,
} from "@/lib/theme";

type Opt<T extends string> = { value: T; label: string };

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly Opt<T>[];
  onChange: (v: T) => void;
}) {
  return (
    <div>
      <div className="mb-1 text-xs font-semibold text-muted">{label}</div>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-xl border border-line bg-paper p-1">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
              value === o.value ? "bg-navy text-white shadow" : "text-ink hover:bg-paper-2"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function setLs(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {}
}

export function InterfaceSettings() {
  const [ready, setReady] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>("system");
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [home, setHome] = useState<string>("/");
  const [motion, setMotion] = useState<"full" | "reduce">("full");

  useEffect(() => {
    setTheme(readThemeMode());
    try {
      setDensity(localStorage.getItem(DENSITY_KEY) === "compact" ? "compact" : "comfortable");
      const h = localStorage.getItem(HOME_KEY) || "/";
      setHome(HOME_OPTIONS.some((o) => o.value === h) ? h : "/");
      setMotion(localStorage.getItem(MOTION_KEY) === "reduce" ? "reduce" : "full");
    } catch {}
    setReady(true);
  }, []);

  return (
    <Card id="interface">
      <h2 className="font-serif text-xl text-navy">Интерфейс</h2>
      <p className="mt-1 text-sm text-muted">
        Тема по умолчанию следует системе телефона или компьютера. Настройки хранятся на этом устройстве.
      </p>
      <div className={`mt-4 grid gap-4 sm:grid-cols-2 ${ready ? "" : "opacity-60"}`}>
        <Segmented<ThemeMode>
          label="Тема"
          value={theme}
          options={[
            { value: "system", label: "Система" },
            { value: "light", label: "Светлая" },
            { value: "dark", label: "Тёмная" },
          ]}
          onChange={(v) => {
            setTheme(v);
            saveThemeMode(v);
          }}
        />
        <Segmented<"comfortable" | "compact">
          label="Плотность"
          value={density}
          options={[
            { value: "comfortable", label: "Комфортная" },
            { value: "compact", label: "Компактная" },
          ]}
          onChange={(v) => {
            setDensity(v);
            setLs(DENSITY_KEY, v);
            toggleRootClass("density-compact", v === "compact");
          }}
        />
        <Segmented<string>
          label="Стартовая страница"
          value={home}
          options={HOME_OPTIONS}
          onChange={(v) => {
            setHome(v);
            setLs(HOME_KEY, v);
            try {
              sessionStorage.setItem(HOME_DONE_KEY, "1");
            } catch {}
          }}
        />
        <Segmented<"full" | "reduce">
          label="Анимации"
          value={motion}
          options={[
            { value: "full", label: "Обычные" },
            { value: "reduce", label: "Меньше" },
          ]}
          onChange={(v) => {
            setMotion(v);
            setLs(MOTION_KEY, v);
            toggleRootClass("motion-reduce", v === "reduce");
          }}
        />
      </div>
    </Card>
  );
}
