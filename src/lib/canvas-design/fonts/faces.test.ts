import assert from "node:assert/strict";
import { test } from "node:test";
import { matchFace } from "./faces";

const faces = [
  { weight: 400, style: "normal" as const },
  { weight: 400, style: "italic" as const },
  { weight: 700, style: "normal" as const },
];

test("подбор веса: точный, 500 к 400, курсив есть, курсива нет", () => {
  assert.equal(matchFace(faces, 400, false)?.weight, 400);
  assert.equal(matchFace(faces, 400, false)?.style, "normal");
  assert.equal(matchFace(faces, 400, true)?.style, "italic");
  assert.equal(matchFace(faces, 500, false)?.weight, 400);
  assert.equal(matchFace(faces, 800, false)?.weight, 700);
  assert.equal(matchFace(faces, 700, true)?.style, "italic");
  assert.equal(matchFace(faces, 700, true)?.weight, 400);
  assert.equal(matchFace([{ weight: 400, style: "normal" }], 400, true)?.style, "normal");
  assert.equal(matchFace([], 400, false), null);
});
