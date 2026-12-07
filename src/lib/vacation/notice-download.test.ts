import assert from "node:assert/strict";
import test from "node:test";
import { contentDisposition, isHeaderByteString } from "@/lib/http/content-disposition";
import { notice123Doc } from "./notice-123";

/** Та же проверка, что undici/Next: заголовок с кодом > 255 (например «У» = 1059) бросает TypeError. */
function setContentDisposition(value: string): { status: number; contentDisposition: string } {
  if (!isHeaderByteString(value)) {
    const i = [...value].findIndex((c) => c.charCodeAt(0) > 255);
    const code = value.charCodeAt(i);
    throw new TypeError(
      `Cannot convert argument to a ByteString because the character at index ${i} has a value of ${code}`,
    );
  }
  return { status: 200, contentDisposition: value };
}

test("номер УО-… в Content-Disposition: 200 и заголовок ByteString-safe (pdf, docx, inline)", () => {
  const doc = notice123Doc({
    year: 2027,
    issuedYmd: "2026-12-07",
    scheduleTitle: "График 2027",
    person: { name: "Тестов Т. Т.", position: "оператор" },
    period: { id: "period-ab12cd", startYmd: "2027-06-01", endYmd: "2027-06-14" },
  });
  assert.match(doc.docNumber, /^УО-2027-/);

  const raw = `attachment; filename="vacation-notice-${doc.docNumber}.pdf"`;
  assert.equal(isHeaderByteString(raw), false);
  assert.throws(() => setContentDisposition(raw), /ByteString because the character at index \d+ has a value of 1059/);

  for (const [format, type] of [
    ["pdf", "attachment"],
    ["docx", "attachment"],
    ["pdf", "inline"],
  ] as const) {
    const filename = `vacation-notice-${doc.docNumber}.${format}`;
    // как в src/app/api/vacations/[id]/notices/[periodId]/route.ts
    const header = contentDisposition(filename, type);
    const res = setContentDisposition(header);
    assert.equal(res.status, 200);
    const got = res.contentDisposition;
    assert.equal(isHeaderByteString(got), true);
    assert.ok([...got].every((c) => c.charCodeAt(0) <= 127));
    assert.ok(got.startsWith(`${type}; filename="vacation-notice-UO-2027-`));
    assert.ok(got.includes("filename*=UTF-8''"));
    assert.ok(got.includes(encodeURIComponent(filename)));
    assert.doesNotMatch(got, /УО/);
  }
});
