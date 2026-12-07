import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import path from "path";
import { fmtRu, MONTH_NOM } from "./dates";
import { measurePeriod, vacationDaysOf } from "./rules";
import type { VacationView } from "./types";

const fontDir = path.join(/* turbopackIgnore: true */ process.cwd(), "src", "fonts");
Font.register({
  family: "DejaVu",
  fonts: [
    { src: path.join(fontDir, "DejaVuSans.ttf") },
    { src: path.join(fontDir, "DejaVuSans-Bold.ttf"), fontWeight: "bold" },
  ],
});

const styles = StyleSheet.create({
  page: { fontFamily: "DejaVu", fontSize: 8, padding: 28, color: "#1c2430" },
  right: { textAlign: "right", marginBottom: 4 },
  h1: { fontSize: 14, fontWeight: "bold", marginTop: 8 },
  sub: { marginBottom: 8, color: "#4b5563" },
  row: { flexDirection: "row", borderBottom: "0.4pt solid #d5d8de", paddingVertical: 3 },
  head: { flexDirection: "row", backgroundColor: "#1e3a5f", color: "#fff", paddingVertical: 4, fontWeight: "bold" },
  c1: { width: "16%" },
  c2: { width: "16%" },
  c3: { width: "22%" },
  c4: { width: "10%" },
  c5: { width: "8%" },
  c6: { width: "12%" },
  c7: { width: "16%" },
  month: { flexDirection: "row", borderBottom: "0.4pt solid #e5e7eb", paddingVertical: 3 },
  name: { width: "22%" },
  cell: { width: "6.5%", fontSize: 6.5 },
});

function T7({ view, orgName }: { view: VacationView; orgName: string }) {
  const rows = view.people.flatMap((person) => {
    const parts = view.periods.filter((p) => p.userId === person.userId);
    if (!parts.length) return [{ person, text: "не запланирован", days: "0", range: "—" }];
    return parts.map((part) => {
      const m = measurePeriod(part.startYmd, part.endYmd, view.holidays);
      return { person, text: part.agreedEarly ? "по соглашению сторон" : m.holidayDays ? `праздники +${m.holidayDays}` : "", days: String(m.vacationDays), range: `${fmtRu(part.startYmd)} – ${fmtRu(part.endYmd)}` };
    });
  });
  return createElement(
    Document,
    null,
    createElement(
      Page,
      { size: "A4", orientation: "landscape", style: styles.page },
      createElement(Text, { style: styles.right }, "Унифицированная форма № Т-7"),
      createElement(Text, { style: styles.right }, "Утверждена постановлением Госкомстата России от 05.01.2004 № 1"),
      createElement(Text, { style: { fontWeight: "bold" } }, orgName || "ООО «Видеаль Медиа»"),
      createElement(Text, { style: styles.h1 }, "ГРАФИК ОТПУСКОВ"),
      createElement(Text, { style: styles.sub }, `на ${view.year} год. Утвердить не позднее ${fmtRu(view.approvalDeadline)} (ст. 123 ТК РФ).`),
      createElement(
        View,
        { style: styles.head },
        createElement(Text, { style: styles.c1 }, "Подразделение"),
        createElement(Text, { style: styles.c2 }, "Должность"),
        createElement(Text, { style: styles.c3 }, "ФИО"),
        createElement(Text, { style: styles.c4 }, "Таб. №"),
        createElement(Text, { style: styles.c5 }, "Дней"),
        createElement(Text, { style: styles.c6 }, "Даты"),
        createElement(Text, { style: styles.c7 }, "Примечание"),
      ),
      ...rows.map((row, i) =>
        createElement(
          View,
          { key: String(i), style: styles.row },
          createElement(Text, { style: styles.c1 }, row.person.department || "—"),
          createElement(Text, { style: styles.c2 }, row.person.position || "—"),
          createElement(Text, { style: styles.c3 }, row.person.name),
          createElement(Text, { style: styles.c4 }, row.person.personnelNumber || "—"),
          createElement(Text, { style: styles.c5 }, row.days),
          createElement(Text, { style: styles.c6 }, row.range),
          createElement(Text, { style: styles.c7 }, row.text),
        ),
      ),
    ),
    createElement(
      Page,
      { size: "A4", orientation: "landscape", style: styles.page },
      createElement(Text, { style: styles.h1 }, `Лента отпусков ${view.year}`),
      createElement(Text, { style: styles.sub }, "Даты по месяцам. Праздники в число дней отпуска не входят."),
      createElement(
        View,
        { style: styles.head },
        createElement(Text, { style: styles.name }, "Сотрудник"),
        ...MONTH_NOM.map((m) => createElement(Text, { key: m, style: styles.cell }, m.slice(0, 3))),
      ),
      ...view.people.map((person) => {
        const total = vacationDaysOf(view.periods, person.userId, view.holidays);
        return createElement(
          View,
          { key: person.userId, style: styles.month },
          createElement(Text, { style: styles.name }, `${person.name} · ${total.vacationDays}/28`),
          ...MONTH_NOM.map((_, index) => {
            const prefix = `${view.year}-${String(index + 1).padStart(2, "0")}`;
            const text = view.periods
              .filter((p) => p.userId === person.userId && p.startYmd.startsWith(prefix))
              .map((p) => `${fmtRu(p.startYmd).slice(0, 5)}`)
              .join(" ");
            return createElement(Text, { key: prefix, style: styles.cell }, text);
          }),
        );
      }),
    ),
  );
}

export async function vacationPdf(view: VacationView, orgName: string): Promise<Buffer> {
  const buf = await renderToBuffer(createElement(T7, { view, orgName }) as never);
  return Buffer.from(buf);
}
