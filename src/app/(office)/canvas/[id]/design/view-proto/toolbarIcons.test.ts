import { test } from "node:test";
import assert from "node:assert/strict";
import { PenTool, Pencil } from "lucide-react";
import { TOOLBAR_ICONS } from "./toolbarIcons";

test("иконки: у пера PenTool, у карандаша Pencil — разные", () => {
  assert.equal(TOOLBAR_ICONS.pen, PenTool);
  assert.equal(TOOLBAR_ICONS.pencil, Pencil);
  assert.notEqual(TOOLBAR_ICONS.pen, TOOLBAR_ICONS.pencil);
});
