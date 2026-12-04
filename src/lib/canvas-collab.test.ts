/** п.4–6 (13.11): права роутов (статическая сверка guard), «Решено», @, колокольчик без push/email, /live («следовать», ревизия комментариев). */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { canResolveThread, splitMentions } from "./canvas-comments";
import { bumpCommentsRev, commentsRev, livePing, liveReset, parseLiveInput } from "./canvas-live";
import { canvasCommentPushOn } from "./canvas-notify";

const API = path.join(process.cwd(), "src/app/api/canvas");
function routes(dir: string, out: string[] = []) {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) routes(p, out);
    else if (n === "route.ts") out.push(p);
  }
  return out;
}

/** Минимальная роль на файл по методу (через canvasFileGuard/requireCanvasRole). Новый роут без строки здесь — тест падает. */
const EXPECT: Record<string, Record<string, string>> = {
  "[id]/doc": { GET: "viewer", PUT: "editor", POST: "editor" },
  "[id]/live": { POST: "viewer" },
  "[id]/comments": { GET: "viewer", POST: "commenter" },
  "[id]/comments/[commentId]": { PATCH: "commenter", DELETE: "commenter" },
  "[id]/comments/[commentId]/attachments": { POST: "commenter" },
  "[id]/comments/[commentId]/attachments/chunk": { POST: "commenter" },
  "[id]/comment-files/[attachmentId]": { GET: "viewer" },
  "[id]/members": { GET: "viewer", POST: "editor" },
  "[id]/members/[userId]": { PATCH: "editor", DELETE: "viewer" /* выйти сам; чужого — editor в removeMember */ },
  "[id]/sharing": { GET: "viewer", PATCH: "owner" },
  "[id]/transfer": { POST: "owner" },
  "[id]/assets": { POST: "editor" },
  "[id]/assets/chunk": { POST: "editor" },
  "[id]/assets/[key]": { GET: "viewer" },
  "[id]/thumb": { GET: "viewer", POST: "editor" },
  "[id]/import": { POST: "editor" },
  "[id]/versions": { GET: "viewer", POST: "editor" },
  "[id]/versions/[versionId]/restore": { POST: "editor" },
  "[id]/remove-bg": { POST: "editor", GET: "editor" },
  // [grok-F] begin
  "[id]/image-edit/source": { GET: "editor" },
  // [grok-F] end
  "[id]/export/file": { GET: "viewer" },
  "[id]/export/pdf": { POST: "viewer" },
  "[id]/duplicate": { POST: "viewer" /* + canvas.edit */ },
  "[id]/favorite": { POST: "viewer", DELETE: "viewer", PUT: "viewer" },
};

test("каждый роут /api/canvas/[id]/* под guard с ожидаемой ролью (матрица API)", () => {
  const seen = new Set<string>();
  for (const f of routes(path.join(API, "[id]"))) {
    const rel = path.relative(API, path.dirname(f));
    if (rel === "[id]") continue; // GET/PATCH/DELETE файла: роль внутри updateCanvasMeta/trashCanvasFile (матрица на БД)
    const exp = EXPECT[rel];
    assert.ok(exp, `нет ожиданий для ${rel} — добавьте строку в EXPECT`);
    seen.add(rel);
    const src = readFileSync(f, "utf8");
    const parts = src.split(/export async function (GET|POST|PUT|PATCH|DELETE)\b/).slice(1);
    for (let i = 0; i < parts.length; i += 2) {
      const method = parts[i];
      const body = parts[i + 1];
      const m = body.match(/canvasFileGuard\(req, id, "(viewer|commenter|editor|owner)"\)|requireCanvasRole\([^,]+, [^,]+, "(viewer|commenter|editor|owner)"/);
      const viaHelper = /^\s*\(?req[^)]*\)\s*\{\s*return (save|handle)\(/.test(body) || body.includes("return save(");
      if (!m && viaHelper) continue; // PUT/POST → общий save() с guard editor
      assert.ok(m, `${rel} ${method}: нет guard`);
      if (exp[method]) assert.equal(m[1] || m[2], exp[method], `${rel} ${method}`);
    }
  }
  assert.ok(seen.size >= 20);
});

test("ws-auth и ws-internal: роль только из canvasRoleFor; внутренние — loopback + секрет", () => {
  const ws = readFileSync(path.join(API, "ws-auth/route.ts"), "utf8");
  assert.match(ws, /isLoopbackRequest\(req\)/);
  assert.match(ws, /canvasRoleFor\(session\.user, fileId\)/);
  for (const f of routes(path.join(API, "ws-internal"))) {
    assert.match(readFileSync(f, "utf8"), /wsInternalGuard|canvasInternalGuard|isLoopbackRequest|checkInternal|internalGuard/, f);
  }
});

test("«Решено»: автор ветки, editor, owner; viewer/без роли — нет", () => {
  assert.equal(canResolveThread("commenter", "me", "me"), true);
  assert.equal(canResolveThread("commenter", "other", "me"), false);
  assert.equal(canResolveThread("editor", "other", "me"), true);
  assert.equal(canResolveThread("owner", null, "me"), true);
  assert.equal(canResolveThread("viewer", "me", "me"), false);
  assert.equal(canResolveThread(null, "me", "me"), false);
});

test("@: себя и повторы не уведомляем, уволенных отбрасываем, без доступа — noAccess, лимит 20", () => {
  const role = (id: string) => (id === "noaccess" ? null : "viewer");
  const r = splitMentions(["a", "a", "me", "fired", "noaccess", "old"], "me", new Set(["a", "noaccess", "old"]), new Set(["old"]), role as never);
  assert.deepEqual(r, { notify: ["a"], noAccess: ["noaccess"] });
  const many = Array.from({ length: 30 }, (_, i) => `u${i}`);
  assert.equal(splitMentions(many, "me", new Set(many), new Set(), () => "viewer").notify.length, 20);
});

test("уведомления Холста: push выключен по умолчанию (колокольчик), email не импортируется", () => {
  const saved = process.env.CANVAS_COMMENT_PUSH;
  delete process.env.CANVAS_COMMENT_PUSH;
  assert.equal(canvasCommentPushOn(), false);
  process.env.CANVAS_COMMENT_PUSH = "1";
  assert.equal(canvasCommentPushOn(), false); // флаг не может включить push
  if (saved === undefined) delete process.env.CANVAS_COMMENT_PUSH;
  else process.env.CANVAS_COMMENT_PUSH = saved;
  for (const f of ["canvas-notify.ts", "canvas-comments.ts", "canvas-sharing.ts", "canvas-live.ts"]) {
    const src = readFileSync(path.join(process.cwd(), "src/lib", f), "utf8");
    assert.doesNotMatch(src, /from "\.\/(notify|mail)"/, f);
    assert.doesNotMatch(src, /sendMail\(/, f);
  }
});

test("/live: вьюпорт и «следую за» — только валидные значения; имя/аватар — с сервера", () => {
  liveReset();
  const a = parseLiveInput({ tab: "tab-aaaaaa", viewport: { cx: 10, cy: -5, zoom: 2 }, following: "cmtuser1", pointer: { x: 1, y: 2 } })!;
  assert.deepEqual(a.viewport, { cx: 10, cy: -5, zoom: 2 });
  assert.equal(a.following, "cmtuser1");
  assert.equal(parseLiveInput({ tab: "tab-aaaaaa", viewport: { cx: 1, cy: 1, zoom: 0 } })!.viewport, null);
  assert.equal(parseLiveInput({ tab: "tab-aaaaaa", viewport: { cx: "x", cy: 1, zoom: 1 } })!.viewport, null);
  assert.equal(parseLiveInput({ tab: "tab-aaaaaa", following: "<script>" })!.following, null);
  livePing("f1", { id: "u1", name: "Гирсов Валерий", avatar: "/api/files/p1" }, a);
  const peers = livePing("f1", { id: "u2", name: "Радле Максим" }, parseLiveInput({ tab: "tab-bbbbbb" })!);
  assert.equal(peers.length, 1);
  assert.deepEqual(peers[0].viewport, { cx: 10, cy: -5, zoom: 2 });
  assert.equal(peers[0].avatar, "/api/files/p1");
  assert.equal(peers[0].name, "Гирсов Валерий");
});

test("ревизия комментариев растёт на файл отдельно (сигнал мудборду через /live)", () => {
  liveReset();
  assert.equal(commentsRev("f1"), 0);
  bumpCommentsRev("f1");
  bumpCommentsRev("f1");
  bumpCommentsRev("f2");
  assert.equal(commentsRev("f1"), 2);
  assert.equal(commentsRev("f2"), 1);
});
