import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RESET_PASSWORD_REFERRER_POLICY,
  applyResetPasswordHeaders,
  captureAndStripResetToken,
} from "./reset-password-url";

test("снимает token из query и возвращает его отдельно", () => {
  const raw = "a".repeat(64);
  const got = captureAndStripResetToken(`http://127.0.0.1:3121/reset-password?token=${raw}`);
  assert.equal(got.token, raw);
  assert.equal(got.displayUrl, "/reset-password");
  assert.equal(got.displayUrl.includes("token"), false);
});

test("сохраняет другие параметры и hash, не оставляя token в адресе", () => {
  const got = captureAndStripResetToken(
    "http://127.0.0.1:3121/reset-password?token=abcDEF123&next=/login#top",
  );
  assert.equal(got.token, "abcDEF123");
  assert.equal(got.displayUrl, "/reset-password?next=%2Flogin#top");
  assert.doesNotMatch(got.displayUrl, /token=/);
});

test("без token в query возвращает пустую строку и тот же путь", () => {
  const got = captureAndStripResetToken("http://127.0.0.1:3121/reset-password");
  assert.equal(got.token, "");
  assert.equal(got.displayUrl, "/reset-password");
});

test("Referrer-Policy: no-referrer ставится только на /reset-password", () => {
  assert.equal(RESET_PASSWORD_REFERRER_POLICY, "no-referrer");
  const reset = new Map<string, string>();
  applyResetPasswordHeaders("/reset-password", reset);
  assert.equal(reset.get("Referrer-Policy"), "no-referrer");
  const other = new Map<string, string>();
  applyResetPasswordHeaders("/login", other);
  applyResetPasswordHeaders("/forgot-password", other);
  assert.equal(other.size, 0);
});
