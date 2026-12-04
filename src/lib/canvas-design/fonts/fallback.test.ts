import assert from "node:assert/strict";
import { test } from "node:test";
import { categoryOfName, substituteFor } from "./fallback";

test("подстановка: serif → PT Serif, остальное → DejaVu Sans", () => {
  assert.equal(substituteFor("Philosopher", "serif"), "PT Serif");
  assert.equal(substituteFor("PT Serif", "serif"), "DejaVu Sans");
  assert.equal(substituteFor("Roboto Mono", "mono"), "DejaVu Sans");
  assert.equal(substituteFor("Comfortaa", "display"), "DejaVu Sans");
  assert.equal(substituteFor("Нет такого", "sans"), "DejaVu Sans");
});

test("категория по имени", () => {
  assert.equal(categoryOfName("PT Serif"), "serif");
  assert.equal(categoryOfName("DejaVu Sans"), "sans");
  assert.equal(categoryOfName("Roboto Mono"), "mono");
  assert.equal(categoryOfName("Some Display"), "display");
});
