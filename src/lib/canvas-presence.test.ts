/** п.5 (13.11): вендор canvas-presence в CRM — «следовать» на дизайне, вьюпорт ↔ konva, соавторы по user.id. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createPresence, stageFromViewport, viewportFromStage, type AwarenessLike } from "./canvas-presence";

type FakeAw = AwarenessLike & { emit(): void };
const all: FakeAw[] = [];
function fakeAwareness(clientID: number, shared: Map<number, Record<string, unknown>>): FakeAw {
  const subs = new Set<(c: { added: number[]; updated: number[]; removed: number[] }, o: unknown) => void>();
  const a: FakeAw = {
    clientID,
    getLocalState: () => shared.get(clientID) ?? null,
    setLocalState: (s) => {
      if (s) shared.set(clientID, s);
      else shared.delete(clientID);
      for (const x of all) x.emit();
    },
    getStates: () => shared,
    on: (_e, cb) => void subs.add(cb),
    off: (_e, cb) => void subs.delete(cb),
    emit: () => subs.forEach((cb) => cb({ added: [], updated: [...shared.keys()], removed: [] }, null)),
  };
  all.push(a);
  return a;
}

test("вьюпорт konva ↔ §2.4: центр и зум лидера сохраняются при другом размере окна", () => {
  const vp = viewportFromStage({ x: -200, y: 100, scale: 2 }, { w: 1000, h: 600 }, "p1");
  assert.deepEqual(vp, { x: 100, y: -50, zoom: 2, w: 500, h: 300, pageId: "p1" });
  const v = stageFromViewport(vp, { w: 800, h: 800 });
  // центр лидера (350, 100) в центре нашего окна (400, 400)
  assert.equal(v.scale, 2);
  assert.equal(400 - 350 * 2, v.x);
  assert.equal(400 - 100 * 2, v.y);
});

test("соавторы: имя/цвет — из user (ставит сайдкар), курсор, «следовать» отдаёт вьюпорт лидера, выход — follow(null)", async () => {
  const shared = new Map<number, Record<string, unknown>>();
  const a = fakeAwareness(1, shared);
  const b = fakeAwareness(2, shared);
  shared.set(1, { user: { id: "u1", name: "Гирсов Валерий", color: "#DA242D", avatar: null } });
  shared.set(2, { user: { id: "u2", name: "Радле Максим", color: "#208139", avatar: null } });
  const pa = createPresence(a, { room: "doc", rates: { cursor: 0, selection: 0, viewport: 0, drag: 0 } as never });
  const pb = createPresence(b, { room: "doc", rates: { cursor: 0, selection: 0, viewport: 0, drag: 0 } as never });
  const got: unknown[] = [];
  pb.onFollowViewport((v) => got.push(v));
  pa.setCursor({ x: 10, y: 20, pageId: "p1" });
  pa.setViewport({ x: 0, y: 0, zoom: 1, w: 800, h: 600, pageId: "p1" });
  pa.flush();
  await new Promise((r) => setTimeout(r, 60));
  const peer = pb.peers().find((p) => p.user.id === "u1")!;
  assert.equal(peer.user.name, "Гирсов Валерий");
  assert.deepEqual(peer.cursor, { x: 10, y: 20, pageId: "p1" });
  pb.follow("u1");
  pb.flush();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(pb.following, "u1");
  pa.setViewport({ x: 50, y: 0, zoom: 2, w: 400, h: 300, pageId: "p1" });
  pa.flush();
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(got.length >= 1, "вьюпорт лидера пришёл");
  assert.deepEqual(pa.followers().map((u) => u.user.id), ["u2"]);
  pb.follow(null);
  assert.equal(pb.following, null);
  pa.destroy();
  pb.destroy();
});
