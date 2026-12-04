/**
 * Список плагинов без React-панелей.
 * Реестр UI и команды нижней панели читают один и тот же список.
 */
export type PluginMeta = {
  id: string;
  name: string;
  icon: string;
  blurb: string;
  keywords?: string;
};

export const PLUGIN_META: readonly PluginMeta[] = [
  {
    id: "icons",
    name: "Иконки",
    icon: "shapes",
    blurb: "Lucide, MDI, Tabler, Phosphor — вставка контуром",
    keywords: "iconify svg",
  },
  {
    id: "content",
    name: "Рыбный текст",
    icon: "type",
    blurb: "Имена, телефоны, адреса, даты и суммы",
    keywords: "lorem content reel ipsum",
  },
  {
    id: "contrast",
    name: "Контраст",
    icon: "contrast",
    blurb: "WCAG AA и AAA, ближайший проходящий цвет",
    keywords: "stark wcag contrast",
  },
  {
    id: "palette",
    name: "Палитры",
    icon: "palette",
    blurb: "Гармонии, образцы и цвета с картинки",
    keywords: "coolors analog complement triad",
  },
  {
    id: "autoflow",
    name: "Связи",
    icon: "spline",
    blurb: "Стрелки по порядку выделения",
    keywords: "autoflow connector arrow",
  },
  {
    id: "rename",
    name: "Имена",
    icon: "case",
    blurb: "Шаблон, нумерация и замена в именах",
    keywords: "rename it $n",
  },
  {
    id: "similar",
    name: "Похожие",
    icon: "layers",
    blurb: "Выделить слои с тем же типом, заливкой, шрифтом",
    keywords: "similayer similar",
  },
  {
    id: "find",
    name: "Замена текста",
    icon: "search",
    blurb: "Страница или документ, регистр и целое слово",
    keywords: "find replace text",
  },
  {
    id: "arc",
    name: "Текст по дуге",
    icon: "baseline",
    blurb: "Буквы по радиусу, углу и направлению",
    keywords: "arc text path",
  },
  {
    id: "blob",
    name: "Блобы",
    icon: "cloud",
    blurb: "Органическая форма от зерна, сложности и контраста",
    keywords: "blob seed haikei",
  },
  {
    id: "mockup",
    name: "Мокапы",
    icon: "smartphone",
    blurb: "Телефон, Android, ноутбук, монитор и окно браузера",
    keywords: "device mockup frame",
  },
  {
    id: "clean",
    name: "Чистка",
    icon: "eraser",
    blurb: "Весь документ: скрытые слои, одиночные группы, пиксели, авто-имена",
    keywords: "clean document",
  },
  {
    id: "photo",
    name: "Фото",
    icon: "image",
    blurb: "Картинки из библиотеки CRM",
    keywords: "photo library stock",
  },
  {
    id: "tidy",
    name: "Прибрать",
    icon: "layout",
    blurb: "Выделенные объекты в сетку с равными промежутками",
    keywords: "tidy up grid",
  },
  {
    // Волна 5, п.52
    id: "templates",
    name: "Шаблоны",
    icon: "template",
    blurb: "Раскадровка, презентация, ретро, канбан и ещё 4",
    keywords: "template шаблон storyboard kanban retro",
  },
];
