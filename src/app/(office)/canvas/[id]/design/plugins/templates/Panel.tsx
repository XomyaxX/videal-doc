"use client";

// Холст, дизайн, волна 5, п.52: панель плагина «Шаблоны» — те же 8 шаблонов, что в галерее списка холстов.
import "../../../../templates/templates.css";
import { useState } from "react";
import type { PluginContext } from "@/lib/canvas-design/plugins/api";
import { insertTemplate } from "@/lib/canvas-design/plugins/templates";
import { CATEGORY_LABEL, templatesIn, type TemplateCategory } from "@/lib/canvas-templates/catalog";
import { TemplatePreview } from "../../../../templates/TemplateGallery";

const TABS: (TemplateCategory | "all")[] = ["all", "design", "moodboard", "meeting", "review"];

export function TemplatesPanel({ host }: { host: PluginContext }) {
  const [tab, setTab] = useState<TemplateCategory | "all">("all");
  const apply = (id: string) => {
    const tpl = templatesIn("all").find((t) => t.id === id);
    if (!tpl) return;
    if (!host.pageId) {
      host.say("Страница ещё не открыта");
      return;
    }
    const roots = insertTemplate(host.doc, host.pageId, host.selected, tpl, host.stopUndo);
    if (!roots.length) {
      host.say("Не удалось вставить шаблон");
      return;
    }
    host.setSelected(roots);
    host.say(`Шаблон «${tpl.title}» вставлен. Shift+1 — показать всё, Ctrl+Z — отменить`);
  };
  return (
    <div className="flex flex-col gap-2" data-testid="plugin-templates">
      <div className="flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button key={t} type="button" className={`vd-canvas-btn ${tab === t ? "vd-canvas-btn-on" : ""}`} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t === "all" ? "Все" : CATEGORY_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {templatesIn(tab).map((tpl) => (
          <button key={tpl.id} type="button" className="cvt-card" onClick={() => apply(tpl.id)} data-testid={`plugin-template-${tpl.id}`} title={`Вставить «${tpl.title}»`}>
            <span className="cvt-thumb">
              <TemplatePreview tpl={tpl} />
            </span>
            <span className="text-[length:var(--cv-fs-11)] font-semibold leading-tight">{tpl.title}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
