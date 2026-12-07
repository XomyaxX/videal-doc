import JSZip from "jszip";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function wText(text: string, opts?: { bold?: boolean; size?: number; align?: "left" | "center" | "right"; after?: number }): string {
  const size = opts?.size ?? 22; // half-points
  const align = opts?.align ?? "left";
  const after = opts?.after ?? 60;
  const rPr = `${opts?.bold ? "<w:b/>" : ""}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>`;
  return `<w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:after="${after}"/></w:pPr><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
}

export function wCell(text: string, width: number, opts?: { bold?: boolean; header?: boolean; align?: "left" | "center" | "right" }): string {
  const fill = opts?.header ? "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"1E3A5F\"/>" : "";
  const color = opts?.header ? "<w:color w:val=\"FFFFFF\"/>" : "";
  const bold = opts?.bold || opts?.header ? "<w:b/>" : "";
  const align = opts?.align ?? "left";
  const rPr = `${bold}${color}<w:sz w:val="18"/><w:szCs w:val="18"/><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>`;
  const lines = text.split("\n");
  const paragraphs = lines.map((line, i) => {
    const before = i === 0 ? 40 : 0;
    const after = i === lines.length - 1 ? 40 : 0;
    return `<w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:before="${before}" w:after="${after}"/></w:pPr><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${esc(line)}</w:t></w:r></w:p>`;
  }).join("");
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${fill}<w:vAlign w:val="center"/><w:noWrap w:val="false"/></w:tcPr>${paragraphs}</w:tc>`;
}

export function wRow(cells: string, header = false): string {
  const trPr = header ? "<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>" : "<w:trPr><w:cantSplit/></w:trPr>";
  return `<w:tr>${trPr}${cells}</w:tr>`;
}

export function wTable(rowsXml: string, width = 9360): string {
  return `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="8A9099"/><w:left w:val="single" w:sz="4" w:color="8A9099"/><w:bottom w:val="single" w:sz="4" w:color="8A9099"/><w:right w:val="single" w:sz="4" w:color="8A9099"/><w:insideH w:val="single" w:sz="4" w:color="8A9099"/><w:insideV w:val="single" w:sz="4" w:color="8A9099"/></w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>${rowsXml}</w:tbl>`;
}

const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
</w:styles>`;

export async function packDocx(bodyXml: string): Promise<Buffer> {
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="851" w:right="1134" w:bottom="851" w:left="1134" w:header="454" w:footer="454"/>
    </w:sectPr>
  </w:body>
</w:document>`;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CT);
  zip.folder("_rels")!.file(".rels", RELS);
  const word = zip.folder("word")!;
  word.file("document.xml", document);
  word.file("styles.xml", STYLES);
  word.folder("_rels")!.file("document.xml.rels", DOC_RELS);
  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return Buffer.from(buf);
}
