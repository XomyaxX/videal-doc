import { Document, Font, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import path from "path";
import { fmtRu } from "./dates";
import type { Notice123Doc } from "./notice-123";

const fontDir = path.join(/* turbopackIgnore: true */ process.cwd(), "src", "fonts");
Font.register({
  family: "DejaVu",
  fonts: [
    { src: path.join(fontDir, "DejaVuSans.ttf") },
    { src: path.join(fontDir, "DejaVuSans-Bold.ttf"), fontWeight: "bold" },
  ],
});

const s = StyleSheet.create({
  page: { fontFamily: "DejaVu", fontSize: 11, padding: 56, color: "#1c2430", lineHeight: 1.4 },
  org: { fontSize: 12, fontWeight: "bold", textAlign: "center" },
  h1: { fontSize: 14, fontWeight: "bold", textAlign: "center", marginTop: 8, marginBottom: 4 },
  sub: { textAlign: "center", marginBottom: 24, color: "#4b5563" },
  p: { marginBottom: 12 },
  sign: { marginTop: 36 },
  hint: { fontSize: 8, color: "#6b7280", textAlign: "center", marginTop: 4 },
});

export function VacationNotice123Document({ doc }: { doc: Notice123Doc }) {
  return (
    <Document>
      <Page size="A4" orientation="portrait" style={s.page}>
        <Text style={s.org}>{doc.orgName}</Text>
        <Text style={s.h1}>Уведомление о начале ежегодного отпуска</Text>
        <Text style={s.sub}>{`№ ${doc.docNumber} от ${fmtRu(doc.issuedYmd)}`}</Text>
        <Text style={s.p}>{`${doc.employeeName}${doc.position ? `, ${doc.position}` : ""}`}</Text>
        <Text style={s.p}>
          {`В соответствии со статьёй 123 Трудового кодекса Российской Федерации уведомляем Вас о том, что согласно утверждённому графику отпусков на ${doc.year} год («${doc.scheduleTitle}») Вам предоставляется ежегодный оплачиваемый отпуск с ${fmtRu(doc.startYmd)} по ${fmtRu(doc.endYmd)} продолжительностью ${doc.vacationDays} календарных дней.`}
        </Text>
        <Text style={s.p}>Уведомление вручается под подпись не позднее чем за две недели до начала отпуска.</Text>
        <View style={s.sign}>
          <Text>С уведомлением ознакомлен(а)    _________________ /                    /    дата __________</Text>
          <Text style={s.hint}>(подпись)                                      (ФИО)</Text>
        </View>
      </Page>
    </Document>
  );
}
