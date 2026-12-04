import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import path from "path";

const fontDir = path.join(/* turbopackIgnore: true */ process.cwd(), "src", "fonts");
Font.register({
  family: "DejaVu",
  fonts: [
    { src: path.join(fontDir, "DejaVuSans.ttf"), fontWeight: "normal" },
    { src: path.join(fontDir, "DejaVuSans-Bold.ttf"), fontWeight: "bold" },
  ],
});

const s = StyleSheet.create({
  page: { fontFamily: "DejaVu", padding: 24, fontSize: 9, color: "#1f2a44" },
  head: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  title: { fontSize: 12, fontWeight: "bold" },
  box: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
});

export type CanvasPdfData = { title: string; stamp: string; png: Buffer; width: number; height: number };

/** PDF холста: одна страница A4 (ориентация по картинке), картинка — PNG, отрисованный клиентом (exportToBlob). */
export function CanvasPdfDocument({ data }: { data: CanvasPdfData }) {
  const landscape = data.width >= data.height;
  const pageW = landscape ? 842 : 595;
  const pageH = landscape ? 595 : 842;
  const maxW = pageW - 48;
  const maxH = pageH - 48 - 24;
  const k = Math.min(maxW / Math.max(1, data.width), maxH / Math.max(1, data.height));
  return (
    <Document title={data.title}>
      <Page size="A4" orientation={landscape ? "landscape" : "portrait"} style={s.page}>
        <View style={s.head}>
          <Text style={s.title}>{data.title}</Text>
          <Text>{data.stamp}</Text>
        </View>
        <View style={s.box}>
          {/* eslint-disable-next-line jsx-a11y/alt-text */}
          <Image src={data.png} style={{ width: data.width * k, height: data.height * k }} />
        </View>
      </Page>
    </Document>
  );
}
