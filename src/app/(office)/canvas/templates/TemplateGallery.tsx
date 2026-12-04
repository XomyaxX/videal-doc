"use client";

// Холст, волна 5, п.52: галерея шаблонов. mode="create" — список холстов (новый холст из шаблона),
// mode="insert" — открытый редактор (вставить шаблон в текущий холст). Карточки 240×160 с превью, фильтр по категориям.
import "./templates.css";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { CATEGORY_LABEL, templatesIn, type CanvasTemplate, type TemplateCategory } from "@/lib/canvas-templates/catalog";
import { previewShapes, previewViewBox } from "@/lib/canvas-templates/preview";

const TABS: (TemplateCategory | "all")[] = ["all", "moodboard", "design", "meeting", "review"];

export function TemplatePreview({ tpl }: { tpl: CanvasTemplate }) {
  return (
    <svg viewBox={previewViewBox(tpl)} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {previewShapes(tpl).map((s, i) =>
        s.k === "rect" ? (
          <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.rx} fill={s.fill} stroke={s.stroke ?? "none"} strokeWidth={s.stroke ? 3 : 0} strokeDasharray={s.dashed ? "12 8" : undefined} />
        ) : s.k === "ellipse" ? (
          <ellipse key={i} cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill={s.fill} />
        ) : (
          <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={s.stroke} strokeWidth={4} />
        ),
      )}
    </svg>
  );
}

export function TemplateGallery(props: {
  mode: "create" | "insert";
  onPick: (tpl: CanvasTemplate) => void | Promise<void>;
  onClose: () => void;
  busy?: boolean;
  error?: string;
  /** Редактор, куда вставляем (для подписи); в списке — не нужен. */
  editor?: "board" | "design";
}) {
  const [tab, setTab] = useState<TemplateCategory | "all">("all");
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { onClose } = props;

  useEffect(() => {
    // Пока галерея открыта, клавиши не доходят до горячих клавиш редактора (S — стикер и т. п.);
    // действия по умолчанию (Tab, Enter, пробел на карточке) не трогаем.
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key !== "Escape") return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    boxRef.current?.querySelector<HTMLButtonElement>(".cvt-card")?.focus();
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const list = templatesIn(tab);
  return (
    <div className="cvt-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} data-testid="templates-scrim">
      <div ref={boxRef} className="cvt-modal" role="dialog" aria-modal="true" aria-labelledby="cvt-title" data-testid="templates-dialog">
        <div className="cvt-head">
          <h2 id="cvt-title">{props.mode === "create" ? "Новый холст из шаблона" : "Вставить шаблон"}</h2>
          <button type="button" className="cvt-close" aria-label="Закрыть" onClick={onClose} data-testid="templates-close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="cvt-tabs" role="group" aria-label="Категория">
          {TABS.map((t) => (
            <button key={t} type="button" className="cvt-tab" aria-pressed={tab === t} onClick={() => setTab(t)} data-testid={`templates-tab-${t}`}>
              {t === "all" ? "Все" : CATEGORY_LABEL[t]}
            </button>
          ))}
        </div>
        {props.error ? <div className="cvt-error" role="alert">{props.error}</div> : null}
        <div className="cvt-grid">
          {list.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="cvt-card"
              disabled={props.busy}
              onClick={() => void props.onPick(tpl)}
              data-testid={`template-${tpl.id}`}
              title={props.mode === "create" ? `Создать «${tpl.title}»` : `Вставить «${tpl.title}»`}
            >
              <span className="cvt-thumb">
                <TemplatePreview tpl={tpl} />
              </span>
              <span className="cvt-name">
                {tpl.title}
                {props.mode === "create" ? <span className="cvt-badge" data-kind={tpl.kind}>{tpl.kind === "design" ? "Дизайн" : "Мудборд"}</span> : null}
              </span>
              <span className="cvt-blurb">{tpl.blurb}</span>
            </button>
          ))}
        </div>
        <div className="cvt-foot">
          {props.mode === "create"
            ? "Новый холст создаётся с доступом «Только я», как обычный. Шаблон можно сразу менять — это копия."
            : `Шаблон встанет ${props.editor === "design" ? "справа от выделения или в начале страницы" : "в центр экрана"}; Ctrl+Z отменит вставку.`}
        </div>
      </div>
    </div>
  );
}
