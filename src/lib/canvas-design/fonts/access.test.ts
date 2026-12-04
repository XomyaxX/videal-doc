import assert from "node:assert/strict";
import { test } from "node:test";
import { canDeleteFont, canSeeFont, canUploadFont } from "./access";

test("права: зритель видит, но не загружает; редактор загружает", () => {
  assert.equal(canSeeFont({ canView: true, superadmin: false }), true);
  assert.equal(canSeeFont({ canView: false, superadmin: true }), true);
  assert.equal(canSeeFont({ canView: false, superadmin: false }), false);
  assert.equal(canUploadFont({ canEdit: false, superadmin: false }), false);
  assert.equal(canUploadFont({ canEdit: true, superadmin: false }), true);
  assert.equal(canUploadFont({ canEdit: false, superadmin: true }), true);
});

test("права: удаляет автор или суперадмин, не чужой редактор", () => {
  const author = { id: "author", superadmin: false };
  const editor = { id: "editor", superadmin: false };
  const viewer = { id: "author", superadmin: false };
  const admin = { id: "root", superadmin: true };
  assert.equal(canDeleteFont(author, "author"), true);
  assert.equal(canDeleteFont(viewer, "author"), true);
  assert.equal(canDeleteFont(editor, "author"), false);
  assert.equal(canDeleteFont(admin, "author"), true);
  assert.equal(canDeleteFont(editor, ""), false);
  assert.equal(canDeleteFont(author, ""), false);
});
