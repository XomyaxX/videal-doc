/**
 * Палитра 12 цветов и цвет от userId — копия `modules/realtime/src/model/presence.ts` (сервер — главный, Q12: он
 * переписывает user.color; клиентская копия нужна для своей плашки до ответа сервера и для тестов). Тест-векторы совпадают.
 * v0.2 (макет 2.1-a + PLAN §9.8): яркость 0,163–0,165 → белый текст плашки ≥ 4,89:1 (норма текста 4,5:1, в макете текст
 * плашек всегда белый), ≥ 3,38:1 к #1E1E1E и к холсту тёмной темы #1D1E21, ≥ 4,33:1 к холсту светлой #F1F1F3. Чистого синего нет —
 * он занят акцентом/своим выделением (--cv-accent #2B5FE8, --cv-sel).
 */
export const PRESENCE_PALETTE: readonly { color: string; name: string }[] = [
  { color: "#DA242D", name: "красный" },
  { color: "#BA5115", name: "оранжевый" },
  { color: "#96680C", name: "охра" },
  { color: "#607A15", name: "оливковый" },
  { color: "#208139", name: "зелёный" },
  { color: "#128064", name: "бирюзовый" },
  { color: "#107C8D", name: "циан" },
  { color: "#6F5DDE", name: "индиго" },
  { color: "#904EDB", name: "фиолетовый" },
  { color: "#B335CC", name: "пурпурный" },
  { color: "#C42EA6", name: "маджента" },
  { color: "#D4256E", name: "розовый" },
];
export const PRESENCE_COLORS: readonly string[] = PRESENCE_PALETTE.map((p) => p.color);

export function colorForUser(userId: string): string {
  let h = 2166136261;
  for (let i = 0; i < userId.length; i++) { h ^= userId.charCodeAt(i); h = Math.imul(h, 16777619); }
  return PRESENCE_COLORS[(h >>> 0) % PRESENCE_COLORS.length];
}

/** Относительная яркость WCAG и контраст — для проверок и выбора цвета текста на плашке. */
export function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Цвет текста на плашке цвета участника: у всей палитры — белый (≥ 4,89:1, как в макете); для чужого цвета — что контрастнее. */
export const labelTextColor = (bg: string) => (contrastRatio(bg, "#FFFFFF") >= contrastRatio(bg, "#1E1E1E") ? "#FFFFFF" : "#1E1E1E");
