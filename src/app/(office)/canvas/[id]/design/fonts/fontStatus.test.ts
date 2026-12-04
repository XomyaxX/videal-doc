import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureFace, faceIsMissing, faceState, reloadOrgFonts } from "./fontStatus";

test("QA P2-13: после удаления шрифта организации текст сразу получает замену, а не пропадает", async () => {
  let fonts: unknown[] = [
    { id: "f1", family: "QA Lobster", style: "normal", weight: 400, format: "ttf", size: 1, sha256: "x", category: "display", uploadedById: "u", createdAt: "", canDelete: true },
  ];
  const prev = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ canUpload: true, fonts }), { status: 200 })) as typeof fetch;
  try {
    await ensureFace("cv1", "QA Lobster", 400, false);
    assert.equal(faceState("QA Lobster", 400, false)?.state, "ready");
    fonts = [];
    await reloadOrgFonts("cv1");
    const st = faceState("QA Lobster", 400, false);
    assert.ok(st, "состояние не стёрто — FontText есть чем рисовать");
    assert.equal(st.state, "missing");
    assert.equal(faceIsMissing("QA Lobster", 400, false), true, "в инспекторе ⚠");
    assert.ok(st.state === "missing" && st.substitute);
  } finally {
    globalThis.fetch = prev;
  }
});
