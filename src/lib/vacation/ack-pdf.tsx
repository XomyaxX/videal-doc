import { Document, Font, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { Style } from "@react-pdf/types";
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
  page: { fontFamily: "DejaVu", fontSize: 8, paddingTop: 36, paddingBottom: 48, paddingHorizontal: 28, color: "#1c2430" },
  org: { fontSize: 11, fontWeight: "bold", textAlign: "center" },
  h1: { fontSize: 13, fontWeight: "bold", textAlign: "center", marginTop: 6 },
  sub: { textAlign: "center", marginTop: 4, marginBottom: 10, color: "#4b5563" },
  table: { width: "100%" },
  tr: { flexDirection: "row", borderLeft: "0.4pt solid #8a9099", borderRight: "0.4pt solid #8a9099", borderBottom: "0.4pt solid #8a9099" },
  head: { backgroundColor: "#1e3a5f", color: "#fff", fontWeight: "bold", borderTop: "0.4pt solid #1e3a5f" },
  th: { padding: 3, borderRight: "0.4pt solid #3a5270", justifyContent: "center" },
  td: { padding: 4, borderRight: "0.4pt solid #d5d8de", justifyContent: "center" },
  c1: { width: "5%" },
  c2: { width: "23%" },
  c3: { width: "16%" },
  c4: { width: "26%" },
  c5: { width: "18%" },
  c6: { width: "12%" },
  last: { borderRight: 0 },
  cellText: { width: "100%" },
  headText: { width: "100%", textAlign: "center" },
  officer: { marginTop: 22, fontSize: 9 },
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

function HeadCell({ width, last, children }: { width: Style; last?: boolean; children: string }) {
  return (
    <View style={[s.th, width, last ? s.last : {}]}>
      <Text style={s.headText}>{children}</Text>
    </View>
  );
}

function Cell({ width, last, children, center }: { width: Style; last?: boolean; children: string | number; center?: boolean }) {
  return (
    <View style={[s.td, width, last ? s.last : {}]}>
      <Text style={center ? s.headText : s.cellText}>{children}</Text>
    </View>
  );
}

function TableHead() {
  return (
    <View style={[s.tr, s.head]} fixed>
      <HeadCell width={s.c1}>№</HeadCell>
      <HeadCell width={s.c2}>ФИО</HeadCell>
      <HeadCell width={s.c3}>Должность</HeadCell>
      <HeadCell width={s.c4}>Периоды отпуска (дней)</HeadCell>
      <HeadCell width={s.c5}>{"Ознакомлен(а),\nподпись"}</HeadCell>
      <HeadCell width={s.c6} last>
        Дата
      </HeadCell>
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
              <Cell width={s.c1} center>{row.n}</Cell>
              <Cell width={s.c2}>{row.name}</Cell>
              <Cell width={s.c3}>{row.position || "—"}</Cell>
              <Cell width={s.c4}>{row.periodsText}</Cell>
              <Cell width={s.c5}> </Cell>
              <Cell width={s.c6} last> </Cell>
            </View>
          ))}
        </View>
        <Text style={s.officer}>Ответственный (кадровик): ____ / ____ / дата</Text>
        <Text style={s.pageNo} fixed render={({ pageNumber, totalPages }) => `стр. ${pageNumber} из ${totalPages}`} />
      </Page>
    </Document>
  );
}
