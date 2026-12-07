import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { buildAckSheet, canExportAck } from "./ack-data";
import { ackDocx } from "./ack-docx";
import type { VacationPerson } from "./types";

function person(id: string, name: string, extra: Partial<VacationPerson> & { status?: string; deletedAt?: string | null } = {}): VacationPerson & { status?: string; deletedAt?: string | null } {
  return {
    userId: id,
    name,
    hireYmd: "2020-01-15",
    allowance: 28,
    priorUsed: 0,
    position: "монтажёр",
    department: "постпродакшн",
    personnelNumber: "00" + id,
    lastName: name.split(" ")[0] || name,
    firstName: "Т",
    middleName: "Т",
    ...extra,
  };
}

test("лист ознакомления только у кадровика и только для approved", () => {
  assert.equal(canExportAck({ canManage: true, status: "approved" }).ok, true);
  assert.equal(canExportAck({ canManage: false, status: "approved" }).ok, false);
  assert.equal(canExportAck({ canManage: true, status: "review" }).ok, false);
  const denied = canExportAck({ canManage: false, status: "approved" });
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.status, 403);
});

test("уволенные не входят в лист ознакомления", () => {
  const sheet = buildAckSheet({
    year: 2027,
    title: "График 2027",
    approvedYmd: "2026-12-15",
    people: [
      person("u1", "Активный А. А.", { status: "active" }),
      person("u2", "Уволенный У. У.", { status: "dismissed" }),
      person("u3", "Удалённый У. У.", { status: "active", deletedAt: "2026-01-01T00:00:00.000Z" }),
    ],
    periods: [
      { userId: "u1", startYmd: "2027-06-01", endYmd: "2027-06-14" },
      { userId: "u2", startYmd: "2027-07-01", endYmd: "2027-07-14" },
    ],
  });
  assert.equal(sheet.rows.length, 1);
  assert.equal(sheet.rows[0].name, "Активный А. А.");
  assert.match(sheet.rows[0].periodsText, /01\.06\.2027/);
  assert.match(sheet.rows[0].periodsText, /14\u00A0дн\./);
  assert.doesNotMatch(sheet.rows[0].periodsText, /14 дн/);
  assert.doesNotMatch(sheet.rows.map((r) => r.name).join(" "), /Уволенный|Удалённый/);
  assert.equal(sheet.orgName, "ООО «Видеаль Медиа»");
  assert.equal(sheet.docNumber, "ГО-2027");
});

test("DOCX листа: отдельные столбцы подписи и даты, строка кадровика внизу", async () => {
  const longName = "Александров-Макетный Константин Геннадьевич";
  const sheet = buildAckSheet({
    year: 2027,
    title: "График 2027",
    approvedYmd: "2026-12-15",
    people: [person("u1", longName, { status: "active", lastName: "Александров-Макетный", firstName: "Константин", middleName: "Геннадьевич" })],
    periods: [{ userId: "u1", startYmd: "2027-06-01", endYmd: "2027-06-14" }],
  });
  const buf = await ackDocx(sheet);
  const zip = await JSZip.loadAsync(buf);
  const xml = await zip.file("word/document.xml")!.async("string");
  assert.match(xml, /Ознакомлен\(а\),/);
  assert.match(xml, />подпись</);
  assert.match(xml, />Дата</);
  assert.doesNotMatch(xml, /С графиком ознакомлен/);
  assert.doesNotMatch(xml, /Подпись, дата/);
  assert.match(xml, /Ответственный \(кадровик\): _{20} \/ _{20} \/ дата/);
  assert.doesNotMatch(xml, /кадровик\): ____ \//);
  assert.match(xml, /Александров-Макетный Константин Геннадьевич/);
});
