import { Document, Font, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import path from "path";
import { fmtRu } from "./dates";
import type { AckSheet } from "./ack-data";

const fontDir = path.join(/* turbopackIgnore: true */ process.cwd(), "src", "fonts");
Font.register({
  family: "DejaVu",
  fonts: [
    { src: path.join(fontDir, "DejaVuSans.ttf") },
    { src: path.join(fontDir, "DejaVuSans-Bold.ttf"), fontWeight: "bold" },
  ],
});

const s = StyleSheet.create({
  page: { fontFamily: "DejaVu", fontSize: 8, paddingTop: 36, paddingBottom: 36, paddingHorizontal: 28, color: "#1c2430" },
  org: { fontSize: 11, fontWeight: "bold", textAlign: "center" },
  h1: { fontSize: 13, fontWeight: "bold", textAlign: "center", marginTop: 6 },
  sub: { textAlign: "center", marginTop: 4, marginBottom: 10, color: "#4b5563" },
  table: { width: "100%" },
  tr: { flexDirection: "row", borderLeft: "0.4pt solid #8a9099", borderRight: "0.4pt solid #8a9099", borderBottom: "0.4pt solid #8a9099" },
  head: { backgroundColor: "#1e3a5f", color: "#fff", fontWeight: "bold", borderTop: "0.4pt solid #1e3a5f" },
  th: { padding: 4, borderRight: "0.4pt solid #3a5270" },
  td: { padding: 4, borderRight: "0.4pt solid #d5d8de" },
  c1: { width: "6%" },
  c2: { width: "24%" },
  c3: { width: "18%" },
  c4: { width: "28%" },
  c5: { width: "12%" },
  c6: { width: "12%" },
  last: { borderRight: 0 },
  pageNo: { position: "absolute", bottom: 16, left: 28, right: 28, textAlign: "center", fontSize: 7, color: "#6b7280" },
});

function Header({ sheet }: { sheet: AckSheet }) {
  const approved = sheet.approvedYmd ? fmtRu(sheet.approvedYmd) : "—";
  return (
    <View>
      <Text style={s.org}>{sheet.orgName}</Text>
      <Text style={s.h1}>{`Лист ознакомления с графиком отпусков на ${sheet.year} год`}</Text>
      <Text style={s.sub}>{`№ ${sheet.docNumber} от ${approved}. ${sheet.title}`}</Text>
    </View>
  );
}

function TableHead() {
  return (
    <View style={[s.tr, s.head]} fixed>
      <Text style={[s.th, s.c1]}>№</Text>
      <Text style={[s.th, s.c2]}>ФИО</Text>
      <Text style={[s.th, s.c3]}>Должность</Text>
      <Text style={[s.th, s.c4]}>Периоды отпуска (дней)</Text>
      <Text style={[s.th, s.c5]}>С графиком ознакомлен(а)</Text>
      <Text style={[s.th, s.c6, s.last]}>Подпись, дата</Text>
    </View>
  );
}

export function VacationAckDocument({ sheet }: { sheet: AckSheet }) {
  return (
    <Document>
      <Page size="A4" orientation="portrait" style={s.page}>
        <Header sheet={sheet} />
        <View style={s.table}>
          <TableHead />
          {sheet.rows.map((row) => (
            <View key={row.userId} style={s.tr} wrap={false}>
              <Text style={[s.td, s.c1]}>{row.n}</Text>
              <Text style={[s.td, s.c2]}>{row.name}</Text>
              <Text style={[s.td, s.c3]}>{row.position || "—"}</Text>
              <Text style={[s.td, s.c4]}>{row.periodsText}</Text>
              <Text style={[s.td, s.c5]}> </Text>
              <Text style={[s.td, s.c6, s.last]}> </Text>
            </View>
          ))}
        </View>
        <Text style={s.pageNo} fixed render={({ pageNumber, totalPages }) => `стр. ${pageNumber} из ${totalPages}`} />
      </Page>
    </Document>
  );
}
