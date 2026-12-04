"use client";

/** Волна 6, п.54: тема (html.dark) и настройка «светлое поле в тёмной теме» → hex поля дизайна.
 *  owner=true (DesignHost) ставит html[data-cv-field] и убирает при размонтировании; меню масштаба только читает/меняет. */
import { useCallback, useEffect, useState } from "react";
import { FIELD_PREF_KEY, fieldBackground, lightField, parseFieldPref, type FieldPref } from "@/lib/canvas-design/view-proto/design-field";

const EVENT = "vd-design-field";

function readPref(): FieldPref {
  try {
    return parseFieldPref(window.localStorage.getItem(FIELD_PREF_KEY));
  } catch {
    return "auto";
  }
}
const readDark = () => typeof document !== "undefined" && document.documentElement.classList.contains("dark");

// Состояние документа, общее для DesignHost (owner), меню масштаба и панели фона страницы.
// legacyOff — «снять авто-светлое поле» на время открытия документа (в память, не в localStorage).
let sharedLegacy = false;
let sharedLegacyOff = false;

export function useDesignField(owner = false, legacyLight = false) {
  const [pref, setPrefState] = useState<FieldPref>("auto");
  const [dark, setDark] = useState(false);
  const [shared, setShared] = useState({ legacy: sharedLegacy, off: sharedLegacyOff });
  useEffect(() => {
    const sync = () => {
      setPrefState(readPref());
      setDark(readDark());
      setShared((o) => (o.legacy === sharedLegacy && o.off === sharedLegacyOff ? o : { legacy: sharedLegacy, off: sharedLegacyOff }));
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      mo.disconnect();
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    if (!owner) return;
    sharedLegacy = legacyLight;
    window.dispatchEvent(new Event(EVENT));
  }, [owner, legacyLight]);
  // у владельца значение берём из аргумента (без задержки на событие), у остальных — из общего состояния
  const legacy = owner ? legacyLight : shared.legacy;
  const off = shared.off;
  const light = lightField(pref, legacy, off);
  const legacyActive = legacy && !off && pref !== "light";
  useEffect(() => {
    if (!owner) return;
    const el = document.documentElement;
    if (light) el.setAttribute("data-cv-field", "light");
    else el.removeAttribute("data-cv-field");
  }, [owner, light]);
  useEffect(() => {
    if (!owner) return;
    return () => {
      document.documentElement.removeAttribute("data-cv-field");
      sharedLegacy = false;
      sharedLegacyOff = false;
    };
  }, [owner]);
  const setPref = useCallback((next: FieldPref) => {
    try {
      window.localStorage.setItem(FIELD_PREF_KEY, next);
    } catch {
      /* без localStorage — только на эту сессию */
    }
    setPrefState(next);
    window.dispatchEvent(new Event(EVENT));
  }, []);
  /** Пункт «Светлое поле»: включить — pref light; выключить — pref auto и снять авто-светлое на текущую сессию. */
  const toggleLight = useCallback(() => {
    const turnOff = lightField(readPref(), sharedLegacy, sharedLegacyOff);
    sharedLegacyOff = turnOff;
    setPref(turnOff ? "auto" : "light");
  }, [setPref]);
  return { dark, pref, setPref, toggleLight, light, legacyActive, bg: fieldBackground(dark, light ? "light" : "auto") };
}
