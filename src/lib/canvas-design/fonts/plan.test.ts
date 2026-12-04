import assert from "node:assert/strict";
import { test } from "node:test";
import { loadBuiltinCatalog } from "./builtin";
import { planDuplicate } from "./plan";
import { planLoad } from "./resolve";
import { pdfDescriptor } from "./pdf-face";

test("дубликат sha256: создать, переиспользовать, восстановить", () => {
  assert.deepEqual(planDuplicate([]), { action: "create" });
  assert.deepEqual(planDuplicate([{ id: "a", deletedAt: null }]), { action: "reuse", id: "a" });
  assert.deepEqual(planDuplicate([{ id: "b", deletedAt: "2026-01-01" }]), { action: "restore", id: "b" });
});

test("план загрузки: организация важнее встроенного, неизвестное — замена", async () => {
  await loadBuiltinCatalog();
  const org = [{ id: "1", family: "Inter", style: "normal" as const, weight: 400, format: "ttf", size: 1, sha256: "a", category: "sans", uploadedById: "u", createdAt: "", canDelete: true }];
  const orgPlan = planLoad({ family: "Inter", weight: 400, italic: false, canvasId: "c", org });
  assert.equal(orgPlan.kind, "files");
  if (orgPlan.kind === "files") assert.match(orgPlan.faces[0].url, /\/api\/canvas\/fonts\/1\?fileId=c/);
  const builtin = planLoad({ family: "Manrope", weight: 500, italic: false, canvasId: "c", org: [] });
  assert.equal(builtin.kind, "files");
  if (builtin.kind === "files") assert.ok(builtin.faces.some((f) => f.unicodeRange));
  const pack = planLoad({ family: "DejaVu Sans", weight: 400, italic: false, canvasId: "c", org: [] });
  assert.equal(pack.kind, "bundled");
  const missing = planLoad({ family: "Comic Sans", weight: 400, italic: false, canvasId: "c", org: [] });
  assert.equal(missing.kind, "missing");
  if (missing.kind === "missing") assert.equal(missing.substitute, "DejaVu Sans");
});

test("дескриптор PDF: 400/700 без weight, 600 с weight", () => {
  assert.deepEqual(pdfDescriptor({ family: "A", weight: 400, style: "normal", file: "a.ttf" }), { family: "A", style: "normal", file: "a.ttf" });
  assert.equal(pdfDescriptor({ family: "A", weight: 700, style: "italic", file: "a.ttf" }).style, "bolditalic");
  assert.equal(pdfDescriptor({ family: "A", weight: 600, style: "normal", file: "a.ttf" }).weight, 600);
});
