/**
 * Генератор контента (как Content Reel): рыбный текст, имена, телефоны, адреса, даты, суммы.
 * Значения детерминированы по номеру слоя, без сети и без случайности.
 */
import { descendants, type NodeIndex } from "@/lib/canvas-ydoc";

export type ContentKind = "lorem" | "name" | "phone" | "address" | "date" | "amount";
export type ContentLang = "ru" | "en";
export type LoremSize = "short" | "sentence" | "paragraph";

const SENT_RU = [
  "Рыбный текст помогает оценить вёрстку до настоящего содержания.",
  "Здесь будет абзац о сроках, составе команды и результате.",
  "Короткая строка показывает кегль и межстрочный интервал.",
  "На этом месте заказчик напишет суть экрана своими словами.",
  "Макет показывает, как абзац ведёт себя в узкой колонке.",
  "Имена, даты и суммы подставляются соседними кнопками.",
  "Пока текста нет, блок уже занимает свою высоту на макете.",
  "После согласования эту фразу заменят на рабочую формулировку.",
];

const SENT_EN = [
  "Placeholder copy shows how the layout holds real content.",
  "This paragraph will later describe the schedule and the team.",
  "A short line checks type size and line spacing.",
  "The client will replace this sentence with the screen purpose.",
  "The mock shows how a paragraph sits in a narrow column.",
  "Names, dates, and amounts come from the other buttons.",
  "Until the copy arrives, the block already keeps its height.",
  "After review this sentence becomes the working wording.",
];

const FEM_RU: [string, string][] = [
  ["Анна", "Соколова"],
  ["Вера", "Лебедева"],
  ["Дарья", "Волкова"],
  ["Инна", "Павлова"],
  ["Ольга", "Новикова"],
  ["Мария", "Козлова"],
];
const MALE_RU: [string, string][] = [
  ["Борис", "Орлов"],
  ["Глеб", "Морозов"],
  ["Егор", "Кузнецов"],
  ["Кирилл", "Смирнов"],
  ["Павел", "Попов"],
  ["Илья", "Васильев"],
];
const FEM_EN: [string, string][] = [
  ["Anna", "Harris"],
  ["Vera", "Collins"],
  ["Diana", "Brooks"],
  ["Irene", "Parker"],
  ["Olivia", "Bennett"],
  ["Mary", "Foster"],
];
const MALE_EN: [string, string][] = [
  ["Boris", "Allen"],
  ["Glen", "Morris"],
  ["Eric", "Cooper"],
  ["Kirill", "Ward"],
  ["Paul", "Bailey"],
  ["Ian", "Powell"],
];

const CITIES_RU = ["Омск", "Москва", "Казань", "Тюмень", "Новосибирск", "Екатеринбург"];
const STREETS_RU = ["Ленина", "Мира", "Кирова", "Пушкина", "Гагарина", "Советская"];
const CITIES_EN = ["Omsk", "Springfield", "Riverside", "Fairview", "Madison", "Georgetown"];
const STREETS_EN = ["Main Street", "Oak Avenue", "Pine Road", "Lake Drive", "Cedar Lane", "Park Boulevard"];

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Текст и стикер. Скрытые тоже заполняем: они лежат внутри выделенного фрейма. Заблокированные — нет. */
const TEXT_TYPES = new Set(["text", "sticky"]);

function ordinal(index: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.floor(index));
}

function sentences(lang: ContentLang): string[] {
  return lang === "ru" ? SENT_RU : SENT_EN;
}

function lorem(lang: ContentLang, index: number, size: LoremSize): string {
  const pool = sentences(lang);
  if (size === "paragraph") {
    return [0, 1, 2].map((k) => pool[(index + k) % pool.length]).join(" ");
  }
  const sentence = pool[index % pool.length];
  if (size === "short") {
    const words = sentence.replace(/\./g, "").split(/\s+/);
    return words.slice(0, 2 + (index % 3)).join(" ");
  }
  return sentence;
}

function person(lang: ContentLang, index: number): string {
  const female = lang === "ru" ? FEM_RU : FEM_EN;
  const male = lang === "ru" ? MALE_RU : MALE_EN;
  const pool = index % 2 === 0 ? female : male;
  const [first, last] = pool[Math.floor(index / 2) % pool.length];
  return `${first} ${last}`;
}

function phone(lang: ContentLang, index: number): string {
  if (lang === "en") {
    const tail = String(index % 100).padStart(2, "0");
    return `+1 202 555-01${tail}`;
  }
  // 7919 взаимно прост с 1_000_000 — соседние номера не совпадают.
  const n = 9_001_112_233 + ((index * 7919) % 1_000_000);
  const s = String(n);
  return `+7 ${s.slice(0, 3)} ${s.slice(3, 6)}-${s.slice(6, 8)}-${s.slice(8, 10)}`;
}

function address(lang: ContentLang, index: number): string {
  const house = 1 + (index % 90);
  if (lang === "ru") {
    const city = CITIES_RU[index % CITIES_RU.length];
    const street = STREETS_RU[(index * 3) % STREETS_RU.length];
    return `г. ${city}, ул. ${street}, д. ${house}`;
  }
  const city = CITIES_EN[index % CITIES_EN.length];
  const street = STREETS_EN[(index * 3) % STREETS_EN.length];
  return `${house} ${street}, ${city}`;
}

/** Календарь от 2 марта 2026, через UTC, чтобы дата не зависела от часового пояса машины. */
function addDays(index: number): { y: number; m: number; d: number } {
  const t = Date.UTC(2026, 2, 2) + index * 86_400_000;
  const dt = new Date(t);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

function dateText(lang: ContentLang, index: number): string {
  const { y, m, d } = addDays(index);
  if (lang === "ru") {
    const dd = String(d).padStart(2, "0");
    const mm = String(m).padStart(2, "0");
    return `${dd}.${mm}.${y}`;
  }
  return `${MONTHS_EN[m - 1]} ${d}, ${y}`;
}

function groupDigits(n: number, sep: string): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

function amount(lang: ContentLang, index: number): string {
  const minor = 125_000 + ((index * 137) % 5_000_000);
  const whole = Math.floor(minor / 100);
  const frac = String(minor % 100).padStart(2, "0");
  if (lang === "ru") return `${groupDigits(whole, " ")},${frac} ₽`;
  return `$${groupDigits(whole, ",")}.${frac}`;
}

export function contentValue(kind: ContentKind, lang: ContentLang, index: number, size: LoremSize = "sentence"): string {
  const i = ordinal(index);
  if (kind === "lorem") return lorem(lang, i, size);
  if (kind === "name") return person(lang, i);
  if (kind === "phone") return phone(lang, i);
  if (kind === "address") return address(lang, i);
  if (kind === "date") return dateText(lang, i);
  return amount(lang, i);
}

export type TextTargets = { ids: string[]; skippedLocked: number };

/**
 * Текстовые слои по выделению: сам слой, если это текст или стикер,
 * и такие же узлы внутри выделенного фрейма, группы и других контейнеров.
 * Порядок — порядок выделения, внутри контейнера обход дерева сверху вниз.
 * Страница целиком не заполняется. Повторный id не дублируется.
 */
export function collectTextTargets(ix: NodeIndex, selected: string[]): TextTargets {
  const seen = new Set<string>();
  const ids: string[] = [];
  let skippedLocked = 0;

  const consider = (id: string) => {
    if (seen.has(id)) return;
    const n = ix.byId[id];
    if (!n || !TEXT_TYPES.has(n.type)) return;
    seen.add(id);
    if (n.locked) {
      skippedLocked += 1;
      return;
    }
    ids.push(id);
  };

  for (const id of selected) {
    const n = ix.byId[id];
    if (!n || n.type === "page") continue;
    consider(id);
    for (const child of descendants(ix, id)) consider(child);
  }
  return { ids, skippedLocked };
}

/** Патчи текста: соседние слои получают разные строки, пока хватает комбинаций. */
export function contentPatches(
  ids: string[],
  kind: ContentKind,
  lang: ContentLang,
  size: LoremSize = "sentence",
): Record<string, { text: string }> {
  const out: Record<string, { text: string }> = {};
  ids.forEach((id, i) => {
    out[id] = { text: contentValue(kind, lang, i, size) };
  });
  return out;
}
