import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { canGrant, maxRole, resolveCanvasRole, roleAtLeast, transferBlockReason, departmentShareAllowed, type AccessFile, type AccessUser } from "./canvas-access";
import { CANVAS_COMMENT_EMAIL } from "./canvas-notify";
import { commentAttachmentMime } from "./canvas-comments";
import { colorFor } from "../app/(office)/canvas/access/client";

const U = (p: Partial<AccessUser> = {}): AccessUser => ({ id: "u", departmentId: "d1", flag: true, view: true, edit: false, manage: false, ...p });
const F = (p: Partial<AccessFile> = {}): AccessFile => ({ ownerId: "own", visibility: "private", departmentId: "d1", departmentRole: "viewer", linkAccess: "none", ...p });
const role = (u: AccessUser, f: AccessFile, m?: string | null, viaLink = true) => resolveCanvasRole(u, f, m ?? null, { viaLink }).role;

test("правило 1: нет флага или canvas.view → null, даже владельцу и admin", () => {
  assert.equal(role(U({ id: "own", flag: false }), F()), null);
  assert.equal(role(U({ id: "own", view: false }), F()), null);
  assert.equal(role(U({ manage: true, view: false }), F()), null);
});

test("приватный: посторонний с canvas.edit не видит (P0)", () => {
  assert.equal(role(U({ edit: true }), F()), null);
  assert.equal(role(U({ edit: true }), F(), null, false), null);
});

test("владелец = owner; canvas.manage = owner с аудитом (roleWithoutManage null)", () => {
  assert.equal(role(U({ id: "own" }), F()), "owner");
  const r = resolveCanvasRole(U({ manage: true }), F(), null, { viaLink: false });
  assert.equal(r.role, "owner");
  assert.equal(r.via, "manage");
  assert.equal(r.roleWithoutManage, null);
});

test("участники: viewer/commenter/editor; editor без canvas.edit → commenter", () => {
  assert.equal(role(U(), F(), "viewer"), "viewer");
  assert.equal(role(U(), F(), "commenter"), "commenter");
  assert.equal(role(U({ edit: true }), F(), "editor"), "editor");
  assert.equal(role(U(), F(), "editor"), "commenter");
  assert.equal(role(U({ edit: true }), F(), "owner"), "editor", "строка owner в CanvasMember не делает владельцем");
});

test("отдел: только просмотр или комментарий, чужой отдел — null", () => {
  assert.equal(role(U({ edit: true }), F({ visibility: "department" })), "viewer");
  assert.equal(role(U(), F({ visibility: "department", departmentRole: "commenter" })), "commenter");
  assert.equal(role(U(), F({ visibility: "department", departmentRole: "editor" })), "viewer");
  assert.equal(role(U({ departmentId: "d2" }), F({ visibility: "department" })), null);
  assert.equal(role(U({ departmentId: null }), F({ visibility: "department", departmentId: null })), null);
});

test("crm (совместимость): edit → editor, только view → viewer", () => {
  assert.equal(role(U({ edit: true }), F({ visibility: "crm" })), "editor");
  assert.equal(role(U(), F({ visibility: "crm" })), "viewer");
});

test("ссылка: view/comment по прямому id, не в списке; legacy edit ≤ commenter", () => {
  assert.equal(role(U(), F({ linkAccess: "view" })), "viewer");
  assert.equal(role(U(), F({ linkAccess: "comment" })), "commenter");
  assert.equal(role(U({ edit: true }), F({ linkAccess: "edit" })), "commenter");
  assert.equal(role(U(), F({ linkAccess: "comment" }), null, false), null);
});

test("максимум из правил", () => {
  assert.equal(role(U({ edit: true }), F({ visibility: "department" }), "editor"), "editor");
  assert.equal(role(U(), F({ visibility: "department", departmentRole: "commenter" }), "viewer"), "commenter");
  assert.equal(maxRole(null, "viewer", "editor", "commenter"), "editor");
  assert.ok(roleAtLeast("owner", "editor") && !roleAtLeast("commenter", "editor") && !roleAtLeast(null, "viewer"));
});

test("выдача ролей: editor ≤ своей, owner до editor, commenter не выдаёт", () => {
  assert.ok(canGrant("owner", "editor"));
  assert.ok(canGrant("editor", "editor") && canGrant("editor", "viewer"));
  // owner не входит в MemberRole; через canGrant всё равно нельзя (ранг выше потолка editor).
  assert.ok(!canGrant("editor", "owner" as "editor"));
  assert.ok(!canGrant("owner", "owner" as "editor"), "владение не выдаётся как роль участника");
  assert.ok(!canGrant("commenter", "viewer"));
  assert.ok(!canGrant(null, "viewer"));
});

test("EMAIL жёстко выключен: флаг false, notify()/mail не импортируются модулями комментариев и доступа", () => {
  assert.equal(CANVAS_COMMENT_EMAIL, false);
  for (const f of ["canvas-notify.ts", "canvas-comments.ts", "canvas-sharing.ts", "canvas-access.ts", "canvas.ts"]) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(src, /from\s+["'](?:@\/lib|\.)\/(?:notify|mail|email|mailer)["']/, `${f} импортирует почту`);
    assert.doesNotMatch(src, /\bnotify\s*\(/, `${f} вызывает notify()`);
  }
});

function lum(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
test("палитра аватаров: белые инициалы ≥ 4.5:1, цвет стабилен по id", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const c = colorFor(`user-${i}`);
    seen.add(c);
    assert.ok((1.05) / (lum(c) + 0.05) >= 4.5, `${c} контраст`);
  }
  assert.equal(seen.size, 12);
  assert.equal(colorFor("abc"), colorFor("abc"));
});

test("BUG-21-01: передача владения — только активному сотруднику с canvas.view и canvas.edit", () => {
  assert.equal(transferBlockReason(null)?.code, "inactive", "уволен/удалён/учётка не активна");
  assert.equal(transferBlockReason({ view: false, edit: false })?.code, "no_view", "без canvas.view");
  assert.equal(transferBlockReason({ view: true, edit: false })?.code, "no_edit", "только canvas.view");
  assert.match(transferBlockReason({ view: true, edit: false })!.message, /нет права редактирования/);
  assert.equal(transferBlockReason({ view: true, edit: true }), null);
});

test("BUG-21-01: обход понижения через роль участника невозможен — editor/owner в CanvasMember без canvas.edit = commenter", () => {
  assert.equal(role(U({ id: "x" }), F(), "editor"), "commenter");
  assert.equal(role(U({ id: "x" }), F(), "owner"), "commenter");
  assert.equal(role(U({ id: "x", view: false }), F(), "editor"), null);
});

test("BUG-21-02: «Отдел» через PATCH /sharing и PATCH /:id — только свой отдел, как при создании; canvas.manage — любой", () => {
  const me = { departmentId: "d1", manage: false };
  const priv = (d: string | null) => ({ visibility: "private", departmentId: d });
  const dep = (d: string | null) => ({ visibility: "department", departmentId: d });
  assert.equal(departmentShareAllowed(me, priv("d1"), dep("d1")), true, "свой отдел");
  assert.equal(departmentShareAllowed(me, priv("d1"), dep("d2")), false, "чужой отдел (QA 121–123)");
  assert.equal(departmentShareAllowed(me, priv("d2"), dep("d2")), false, "отдел сменили заранее через PATCH /:id, затем включили «Отдел»");
  assert.equal(departmentShareAllowed(me, dep("d1"), dep("d2")), false, "перенос холста «для отдела» в чужой отдел");
  assert.equal(departmentShareAllowed(me, dep("d2"), dep("d2")), true, "цель не меняется (смена роли/ссылки) — не блокируем");
  assert.equal(departmentShareAllowed(me, priv("d2"), priv("d3")), true, "приватный: отдел — только метка");
  assert.equal(departmentShareAllowed({ departmentId: "d1", manage: true }, priv("d1"), dep("d2")), true, "canvas.manage");
  assert.equal(departmentShareAllowed({ departmentId: null, manage: false }, priv(null), dep("d2")), false, "без своего отдела");
});

test("BUG-21-04: вложение комментария — тип по магическим байтам; HTML под .png → null (415)", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
  const html = Buffer.from("<html><script>alert(1)</script></html>");
  assert.equal(commentAttachmentMime(png, "image/png", "a.png"), "image/png");
  assert.equal(commentAttachmentMime(jpg, "image/jpeg", "a.jpg"), "image/jpeg");
  assert.equal(commentAttachmentMime(jpg, "image/png", "photo.png"), "image/jpeg", "JPEG с расширением .png — по содержимому");
  assert.equal(commentAttachmentMime(html, "image/png", "fake.png"), null);
  assert.equal(commentAttachmentMime(html, "image/jpeg", "fake.jpg"), null);
  assert.equal(commentAttachmentMime(html, "image/webp", "fake.webp"), null);
  assert.equal(commentAttachmentMime(Buffer.from("<html>%PDF-1.4"), "application/pdf", "x.pdf"), null, "%PDF- не в начале");
  assert.equal(commentAttachmentMime(Buffer.from("%PDF-1.7\n..."), "application/pdf", "x.pdf"), "application/pdf");
  assert.equal(commentAttachmentMime(html, "model/obj", "x.obj"), null, "3D по расширению — не для комментариев");
  assert.equal(commentAttachmentMime(html, "application/msword", "x.doc"), null);
});
