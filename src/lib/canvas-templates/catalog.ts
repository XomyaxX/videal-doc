// Холст, волна 5, п.52: библиотека шаблонов (как галерея FigJam / Figma Community).
// Шаблон — JSON-снимок документа в нейтральном виде: список блоков в координатах шаблона (0,0 — левый верх).
// Из блоков строятся и сцена мудборда (Excalidraw, ./board.ts), и узлы дизайна (Yjs, ./design.ts), и превью (./preview.ts).
// Шаблоны лежат в коде (без таблиц БД); права — как у любого холста: создать может тот, кто может создать холст,
// вставить — тот, кто может править этот холст.

export const TEMPLATES_ENABLED = true;

export type TemplateCategory = "moodboard" | "design" | "meeting" | "review";
export type TemplateKind = "board" | "design";

export const CATEGORY_LABEL: Record<TemplateCategory, string> = {
  moodboard: "Мудборд",
  design: "Дизайн",
  meeting: "Встреча",
  review: "Правки",
};

type Pos = { x: number; y: number };
type Box = Pos & { w: number; h: number };
/** in — key секции/фрейма, в который входит блок (одна вложенность). */
type InFrame = { in?: string };

export type FrameBlock = Box & { t: "frame"; key: string; name: string; fill: string | null };
export type RectBlock = Box & InFrame & { t: "rect"; fill: string; stroke?: string; radius?: number; dashed?: boolean; text?: string; fontSize?: number; color?: string };
export type EllipseBlock = Box & InFrame & { t: "ellipse"; fill: string; stroke?: string; text?: string; fontSize?: number; color?: string };
export type StickyBlock = Box & InFrame & { t: "sticky"; fill: string; text: string };
export type TextBlock = Pos & InFrame & { t: "text"; w: number; text: string; fontSize: number; bold?: boolean; color?: string; align?: "left" | "center" };
export type ArrowBlock = InFrame & { t: "arrow"; x1: number; y1: number; x2: number; y2: number; color?: string };
export type Block = FrameBlock | RectBlock | EllipseBlock | StickyBlock | TextBlock | ArrowBlock;

export type CanvasTemplate = {
  id: string;
  title: string;
  blurb: string;
  category: TemplateCategory;
  /** В каком редакторе шаблон открывается из галереи по умолчанию (вставить можно в любой). */
  kind: TemplateKind;
  w: number;
  h: number;
  blocks: Block[];
};

export const STICKY = { yellow: "#ffec99", pink: "#fcc2d7", green: "#b2f2bb", blue: "#a5d8ff", orange: "#ffd8a8", violet: "#d0bfff" } as const;
const SEC = { gray: "#f1f3f5", red: "#ffe3e3", orange: "#ffe8cc", yellow: "#fff3bf", green: "#d3f9d8", teal: "#c3fae8", blue: "#d0ebff", violet: "#e5dbff", pink: "#ffdeeb" } as const;
const INK = "#1e1e1e";
const MUTED = "#868e96";
const LINE = "#ced4da";

const ST = 200; // стикер 200×160
const SH = 160;

function stickies(frame: string, x0: number, y0: number, cols: number, fill: string, texts: string[], gap = 20): StickyBlock[] {
  return texts.map((text, i) => ({
    t: "sticky",
    in: frame,
    x: x0 + (i % cols) * (ST + gap),
    y: y0 + Math.floor(i / cols) * (SH + gap),
    w: ST,
    h: SH,
    fill,
    text,
  }));
}

function title(text: string, sub: string, w = 900): Block[] {
  return [
    { t: "text", x: 0, y: 0, w, text, fontSize: 40, bold: true, color: INK },
    { t: "text", x: 0, y: 60, w, text: sub, fontSize: 20, color: MUTED },
  ];
}

// ---------- 1. Список правок по сцене ----------
function editsScene(): CanvasTemplate {
  const cols: [string, string, string, string[]][] = [
    ["todo", "Исправить", SEC.red, ["00:04 — убрать логотип в правом углу", "00:12 — подтянуть цвет неба к референсу", "00:27 — сократить паузу перед репликой"]],
    ["doing", "В работе", SEC.yellow, ["00:18 — заменить музыку на версию 2", "Титры: шрифт как в гайде"]],
    ["done", "Готово", SEC.green, ["00:01 — стабилизировать первый план"]],
  ];
  const blocks: Block[] = [
    ...title("Сцена 01 — список правок", "Проект · версия монтажа · дата показа. Одна правка — один стикер: таймкод и что сделать."),
    { t: "rect", x: 0, y: 110, w: 1440, h: 56, fill: SEC.gray, stroke: LINE, radius: 8, text: "Проект: ____    Версия: v1    Режиссёр: ____    Дедлайн правок: ____", fontSize: 20, color: INK },
  ];
  cols.forEach(([key, name, fill, texts], i) => {
    const x = i * 490;
    blocks.push({ t: "frame", key, name, x, y: 200, w: 460, h: 640, fill });
    blocks.push(...stickies(key, x + 20, 240, 2, i === 2 ? STICKY.green : i === 1 ? STICKY.yellow : STICKY.pink, texts));
  });
  return { id: "edits-scene", title: "Список правок по сцене", blurb: "Таймкоды правок по колонкам: исправить, в работе, готово", category: "review", kind: "board", w: 1440, h: 840, blocks };
}

// ---------- 2. Мудборд персонажа ----------
function characterBoard(): CanvasTemplate {
  const blocks: Block[] = [
    ...title("Персонаж: Имя", "Образ, палитра, характер и детали — соберите референсы в одном месте.", 1200),
    { t: "frame", key: "look", name: "Образ", x: 0, y: 120, w: 700, h: 520, fill: SEC.blue },
    { t: "rect", in: "look", x: 30, y: 170, w: 300, h: 440, fill: "#ffffff", stroke: LINE, dashed: true, radius: 8, text: "Перетащите фото в полный рост", fontSize: 20, color: MUTED },
    { t: "rect", in: "look", x: 360, y: 170, w: 310, h: 210, fill: "#ffffff", stroke: LINE, dashed: true, radius: 8, text: "Лицо крупно", fontSize: 20, color: MUTED },
    { t: "rect", in: "look", x: 360, y: 400, w: 310, h: 210, fill: "#ffffff", stroke: LINE, dashed: true, radius: 8, text: "Поза и жест", fontSize: 20, color: MUTED },
    { t: "frame", key: "palette", name: "Палитра", x: 740, y: 120, w: 460, h: 240, fill: SEC.gray },
    ...["#343a40", "#c92a2a", "#e8590c", "#f2c94c", "#2f9e44"].map((fill, i): Block => ({ t: "ellipse", in: "palette", x: 770 + i * 84, y: 190, w: 64, h: 64, fill, stroke: fill })),
    { t: "text", in: "palette", x: 770, y: 290, w: 400, text: "Основной · акцент · кожа · волосы · фон", fontSize: 16, color: MUTED },
    { t: "frame", key: "traits", name: "Характер", x: 740, y: 400, w: 460, h: 240, fill: SEC.yellow },
    ...stickies("traits", 760, 440, 2, STICKY.yellow, ["Смелый, но осторожный с чужими"]),
    ...stickies("traits", 980, 440, 1, STICKY.orange, ["Любимая фраза"]),
    { t: "frame", key: "props", name: "Одежда и детали", x: 0, y: 680, w: 1200, h: 220, fill: SEC.violet },
    ...stickies("props", 20, 720, 5, STICKY.violet, ["Куртка", "Обувь", "Аксессуар", "Причёска", "Особая примета"], 30),
  ];
  return { id: "character-moodboard", title: "Мудборд персонажа", blurb: "Образ, палитра, характер и детали героя", category: "moodboard", kind: "board", w: 1200, h: 900, blocks };
}

// ---------- 3. Раскадровка 16:9 ----------
function storyboard(): CanvasTemplate {
  const blocks: Block[] = [...title("Раскадровка", "Шесть кадров 16:9. Под кадром — время, действие и звук.", 1500)];
  for (let i = 0; i < 6; i++) {
    const x = (i % 3) * 520;
    const y = 120 + Math.floor(i / 3) * 420;
    const key = `shot${i + 1}`;
    blocks.push({ t: "frame", key, name: `Кадр ${i + 1}`, x, y, w: 480, h: 270, fill: "#f1f3f5" });
    blocks.push({ t: "text", in: key, x: x + 16, y: y + 16, w: 200, text: `${i + 1}`, fontSize: 28, bold: true, color: MUTED });
    blocks.push({ t: "text", x, y: y + 284, w: 480, text: `0:${String(i * 3).padStart(2, "0")}–0:${String(i * 3 + 3).padStart(2, "0")} · План: общий`, fontSize: 16, bold: true, color: INK });
    blocks.push({ t: "text", x, y: y + 310, w: 480, text: "Действие: что происходит в кадре", fontSize: 16, color: INK });
    blocks.push({ t: "text", x, y: y + 334, w: 480, text: "Звук: реплика, музыка, шумы", fontSize: 16, color: MUTED });
  }
  return { id: "storyboard-16x9", title: "Раскадровка 16:9", blurb: "Шесть кадров 16:9 с таймингом, действием и звуком", category: "design", kind: "design", w: 1520, h: 920, blocks };
}

// ---------- 4. Ретро ----------
function retro(): CanvasTemplate {
  const cols: [string, string, string, string, string[]][] = [
    ["good", "Что было хорошо", SEC.green, STICKY.green, ["Быстро согласовали сценарий", "Хороший свет на площадке"]],
    ["bad", "Что улучшить", SEC.red, STICKY.pink, ["Поздно получили исходники", "Мало времени на цветокор"]],
    ["ideas", "Идеи", SEC.yellow, STICKY.yellow, ["Чек-лист перед сменой"]],
    ["actions", "Действия", SEC.blue, STICKY.blue, ["Кто · что · к какому сроку"]],
  ];
  const blocks: Block[] = [...title("Ретро проекта", "5 минут молча пишем стикеры, потом группируем и голосуем. Действия — с ответственным и сроком.", 1880)];
  cols.forEach(([key, name, fill, sticky, texts], i) => {
    const x = i * 480;
    blocks.push({ t: "frame", key, name, x, y: 120, w: 450, h: 620, fill });
    blocks.push(...stickies(key, x + 15, 160, 2, sticky, texts));
  });
  return { id: "retro", title: "Ретро", blurb: "Хорошо, улучшить, идеи и действия команды", category: "meeting", kind: "board", w: 1890, h: 740, blocks };
}

// ---------- 5. Презентация клиента ----------
function clientDeck(): CanvasTemplate {
  const slides: [string, string, string][] = [
    ["Обложка", "Название проекта", "Клиент · дата · команда"],
    ["Задача", "Что нужно клиенту", "Цель, аудитория, где покажем, ограничения"],
    ["Идея", "Ключевая идея", "Одна фраза и 2–3 референса"],
    ["Решение", "Как сделаем", "Формат, хронометраж, стиль, этапы"],
    ["Сроки и бюджет", "План работ", "Этапы с датами и стоимость"],
    ["Контакты", "Спасибо!", "Имя · телефон · почта"],
  ];
  const blocks: Block[] = [];
  slides.forEach(([name, head, sub], i) => {
    const x = (i % 3) * 1020;
    const y = Math.floor(i / 3) * 620;
    const key = `slide${i + 1}`;
    const dark = i === 0 || i === 5;
    blocks.push({ t: "frame", key, name: `${i + 1}. ${name}`, x, y, w: 960, h: 540, fill: dark ? "#1e1e1e" : "#ffffff" });
    blocks.push({ t: "rect", in: key, x: x + 64, y: y + 64, w: 48, h: 8, fill: "#4c6ef5", radius: 4 });
    blocks.push({ t: "text", in: key, x: x + 64, y: y + (dark ? 200 : 100), w: 832, text: head, fontSize: dark ? 64 : 48, bold: true, color: dark ? "#ffffff" : INK });
    blocks.push({ t: "text", in: key, x: x + 64, y: y + (dark ? 300 : 180), w: 832, text: sub, fontSize: 24, color: dark ? "#adb5bd" : MUTED });
    if (!dark) blocks.push({ t: "rect", in: key, x: x + 64, y: y + 240, w: 832, h: 236, fill: "#f1f3f5", radius: 12, text: "Картинка или схема", fontSize: 20, color: MUTED });
  });
  return { id: "client-presentation", title: "Презентация клиента", blurb: "Шесть слайдов 16:9: задача, идея, решение, сроки", category: "design", kind: "design", w: 3000, h: 1160, blocks };
}

// ---------- 6. Канбан ----------
function kanban(): CanvasTemplate {
  const cols: [string, string, string, string, string[]][] = [
    ["backlog", "Бэклог", SEC.gray, STICKY.yellow, ["Сценарий ролика", "Подбор локации", "Кастинг"]],
    ["doing", "В работе", SEC.blue, STICKY.blue, ["Съёмка, день 1"]],
    ["review", "На проверке", SEC.orange, STICKY.orange, ["Черновой монтаж"]],
    ["done", "Готово", SEC.green, STICKY.green, ["Бриф согласован"]],
  ];
  const blocks: Block[] = [...title("Канбан", "Перетаскивайте стикеры между колонками. В работе — не больше трёх задач.", 1000)];
  cols.forEach(([key, name, fill, sticky, texts], i) => {
    const x = i * 270;
    blocks.push({ t: "frame", key, name, x, y: 120, w: 250, h: 720, fill });
    blocks.push(...texts.map((text, j): StickyBlock => ({ t: "sticky", in: key, x: x + 25, y: 160 + j * 180, w: ST, h: SH, fill: sticky, text })));
  });
  return { id: "kanban", title: "Канбан", blurb: "Бэклог, в работе, на проверке, готово", category: "meeting", kind: "board", w: 1060, h: 840, blocks };
}

// ---------- 7. Карта пути ----------
function journey(): CanvasTemplate {
  const stages = ["Узнал", "Выбрал", "Заказал", "Получил", "Рекомендовал"];
  const rows: [string, string, string][] = [
    ["acts", "Действия", STICKY.blue],
    ["thoughts", "Мысли", STICKY.yellow],
    ["feel", "Эмоции", STICKY.pink],
    ["ideas", "Возможности", STICKY.green],
  ];
  const X0 = 200;
  const CW = 240;
  const blocks: Block[] = [...title("Карта пути клиента", "Этапы слева направо, по строкам — что клиент делает, думает и чувствует, и что можно улучшить.", 1400)];
  stages.forEach((s, i) => {
    blocks.push({ t: "rect", x: X0 + i * CW, y: 120, w: 200, h: 64, fill: "#343a40", stroke: "#343a40", radius: 8, text: s, fontSize: 20, color: "#ffffff" });
    if (i < stages.length - 1) blocks.push({ t: "arrow", x1: X0 + i * CW + 204, y1: 152, x2: X0 + (i + 1) * CW - 4, y2: 152, color: MUTED });
  });
  rows.forEach(([key, name, fill], r) => {
    const y = 220 + r * 200;
    blocks.push({ t: "frame", key, name, x: 0, y, w: X0 + stages.length * CW, h: 180, fill: SEC.gray });
    blocks.push({ t: "text", in: key, x: 20, y: y + 70, w: 160, text: name, fontSize: 20, bold: true, color: INK });
    blocks.push({ t: "sticky", in: key, x: X0, y: y + 10, w: ST, h: SH, fill, text: r === 3 ? "Что улучшить на этом шаге" : "…" });
  });
  return { id: "journey-map", title: "Карта пути", blurb: "Этапы клиента: действия, мысли, эмоции, возможности", category: "moodboard", kind: "board", w: X0 + stages.length * CW, h: 1020, blocks };
}

// ---------- 8. Интро-шаблон соцсетей ----------
function socialIntro(): CanvasTemplate {
  const fmts: [string, string, number, number, number][] = [
    ["story", "Stories 9:16 · 1080×1920", 0, 540, 960],
    ["post", "Пост 1:1 · 1080×1080", 600, 540, 540],
    ["cover", "Обложка видео 16:9 · 1920×1080", 1200, 960, 540],
  ];
  const blocks: Block[] = [];
  fmts.forEach(([key, name, x, w, h]) => {
    blocks.push({ t: "frame", key, name, x, y: 0, w, h, fill: "#1e1e1e" });
    blocks.push({ t: "ellipse", in: key, x: x + 40, y: 40, w: 72, h: 72, fill: "#4c6ef5", stroke: "#4c6ef5", text: "ЛОГО", fontSize: 14, color: "#ffffff" });
    blocks.push({ t: "text", in: key, x: x + 40, y: h - 220, w: w - 80, text: "Заголовок интро", fontSize: 48, bold: true, color: "#ffffff" });
    blocks.push({ t: "text", in: key, x: x + 40, y: h - 140, w: w - 80, text: "Подзаголовок · дата · @аккаунт", fontSize: 24, color: "#adb5bd" });
    blocks.push({ t: "rect", in: key, x: x + 40, y: h - 80, w: 160, h: 8, fill: "#f59f00", radius: 4 });
  });
  return { id: "social-intro", title: "Интро-шаблон соцсетей", blurb: "Stories, пост и обложка видео с местом под логотип", category: "design", kind: "design", w: 2160, h: 960, blocks };
}

export const TEMPLATES: readonly CanvasTemplate[] = [editsScene(), characterBoard(), storyboard(), retro(), clientDeck(), kanban(), journey(), socialIntro()];

const ID_RE = /^[a-z0-9-]{1,40}$/;

export function getTemplate(id: unknown): CanvasTemplate | null {
  if (typeof id !== "string" || !ID_RE.test(id)) return null;
  return TEMPLATES.find((t) => t.id === id) ?? null;
}

export function templatesIn(category: TemplateCategory | "all"): CanvasTemplate[] {
  return TEMPLATES.filter((t) => category === "all" || t.category === category);
}

/** Габариты содержимого шаблона (по блокам). */
export function blockBounds(b: Block): Box {
  if (b.t === "arrow") return { x: Math.min(b.x1, b.x2), y: Math.min(b.y1, b.y2), w: Math.abs(b.x2 - b.x1), h: Math.abs(b.y2 - b.y1) };
  if (b.t === "text") return { x: b.x, y: b.y, w: b.w, h: Math.round(b.fontSize * 1.35) };
  return { x: b.x, y: b.y, w: b.w, h: b.h };
}

/** Грубый перенос строк по ширине (средняя ширина знака ≈ 0,58 кегля) — без DOM, одинаково на сервере и в браузере. */
export function wrapText(text: string, maxWidth: number, fontSize: number): string[] {
  const perLine = Math.max(4, Math.floor(maxWidth / (fontSize * 0.58)));
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) line = word;
      else if ((line + " " + word).length <= perLine) line += " " + word;
      else {
        out.push(line);
        line = word;
      }
      while (line.length > perLine) {
        out.push(line.slice(0, perLine));
        line = line.slice(perLine);
      }
    }
    out.push(line);
  }
  return out;
}

export function textWidth(line: string, fontSize: number) {
  return Math.ceil(line.length * fontSize * 0.58);
}
