import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("миграция CanvasFont только создаёт таблицу и индексы", () => {
  const sql = readFileSync("prisma/migrations/20261113180000_canvas_fonts/migration.sql", "utf8");
  const code = sql.replace(/--.*$/gm, "");
  assert.match(code, /CREATE TABLE IF NOT EXISTS "CanvasFont"/);
  assert.match(code, /CREATE INDEX IF NOT EXISTS "CanvasFont_sha256_idx"/);
  assert.match(code, /CREATE UNIQUE INDEX IF NOT EXISTS "CanvasFont_sha256_active_idx"/);
  assert.doesNotMatch(code, /\bALTER\b/i);
  assert.doesNotMatch(code, /\bDROP\b/i);
  assert.match(readFileSync("prisma/schema.prisma", "utf8"), /model CanvasFont \{/);
});
