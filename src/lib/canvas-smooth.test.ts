import { test } from "node:test";
import assert from "node:assert/strict";
import {
  POINTER_JUMP_MS,
  PointerSmoother,
  SMOOTH_APPEAR_MS,
  SMOOTH_MAX_ELEMENTS,
  SMOOTH_MOVE_MS,
  frameElement,
  lerpAngle,
  planAnimations,
  substituteTargets,
  type SmoothEl,
} from "./canvas-smooth";

const el = (id: string, over: Partial<SmoothEl> = {}): SmoothEl => ({
  id,
  type: "rectangle",
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  angle: 0,
  opacity: 100,
  isDeleted: false,
  version: 1,
  versionNonce: 1,
  ...over,
});
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test("smooth: указатель едет между точками без телепортации", () => {
  const s = new PointerSmoother();
  s.push(0, 0, 0);
  assert.deepEqual(s.sample(10), { x: 0, y: 0 });
  s.push(100, 0, 500); // следующая точка через 0,5 с
  const a = s.sample(500);
  near(a.x, 0); // в момент прихода — там же, где был (нет скачка)
  const mid = s.sample(500 + s.gap * 0.5);
  assert.ok(mid.x > 20 && mid.x < 80, `середина пути: ${mid.x}`);
  assert.ok(s.moving(600));
  const end = s.sample(500 + 2000);
  near(end.x, 100);
  assert.equal(s.moving(2600), false);
  // новая точка на полпути — старт от текущего положения (непрерывно)
  s.push(200, 0, 3000);
  const before = s.sample(3100);
  s.push(300, 0, 3100);
  near(s.sample(3100).x, before.x);
  // монотонность: x не убывает при движении вправо
  let prev = -Infinity;
  for (let t = 3100; t < 4000; t += 16) {
    const x = s.sample(t).x;
    assert.ok(x >= prev - 1e-9);
    prev = x;
  }
});

test("smooth: большой скачок — короткая анимация, та же точка — стоим", () => {
  const s = new PointerSmoother();
  s.push(0, 0, 0);
  s.push(10, 0, 300);
  s.push(5000, 0, 600, 1); // > 700 px экрана
  const half = s.sample(600 + POINTER_JUMP_MS / 2);
  assert.ok(half.x > 10 && half.x < 5000);
  near(s.sample(600 + POINTER_JUMP_MS).x, 5000);
  // при zoom 0.1 тот же путь в сцене — короткий на экране: не скачок, обычная скорость
  const z = new PointerSmoother();
  z.push(0, 0, 0);
  z.push(1000, 0, 300, 0.1);
  assert.ok(z.sample(300 + POINTER_JUMP_MS).x < 1000);
  // повтор той же точки не сбрасывает движение
  const r = new PointerSmoother();
  r.push(0, 0, 0);
  r.push(100, 0, 400);
  const m = r.sample(500).x;
  r.push(100, 0, 500);
  near(r.sample(500).x, m);
});

test("smooth: угол по короткой дуге", () => {
  const a = (350 * Math.PI) / 180;
  const b = (10 * Math.PI) / 180;
  const mid = lerpAngle(a, b, 0.5);
  near(Math.cos(mid), 1, 1e-9);
  near(Math.sin(mid), 0, 1e-9);
});

test("smooth: перемещение чужого объекта анимируется, кадр не меняет ревизию", () => {
  const shown = new Map([["a", el("a")]]);
  const remote = el("a", { x: 200, y: 100, width: 200, version: 5, versionNonce: 77 });
  const plan = planAnimations(shown, [remote], new Map(), 1000);
  const an = plan.get("a")!;
  assert.equal(an.kind, "move");
  assert.equal(an.dur, SMOOTH_MOVE_MS);
  const f0 = frameElement(an, 1000);
  assert.equal(f0.done, false);
  near(f0.el.x, 0);
  const fm = frameElement(an, 1000 + SMOOTH_MOVE_MS / 2);
  assert.ok(fm.el.x > 0 && fm.el.x < 200 && fm.el.width > 100 && fm.el.width < 200);
  assert.equal(fm.el.version, 5);
  assert.equal(fm.el.versionNonce, 77);
  const fe = frameElement(an, 1000 + SMOOTH_MOVE_MS);
  assert.equal(fe.done, true);
  assert.equal(fe.el, remote); // в конце — ровно итоговый объект
});

test("smooth: новые — появление; свои/неизменные/пропущенные — без анимации; массовая смена — без анимации", () => {
  const mine = el("m", { x: 5, version: 9, versionNonce: 3 });
  const shown = new Map<string, SmoothEl>([
    ["m", mine],
    ["same", el("same", { version: 2 })],
    ["drag", el("drag")],
    ["gone", el("gone", { isDeleted: true })],
  ]);
  const merged = [
    mine, // reconcile оставил мою версию
    el("same", { version: 2 }),
    el("drag", { x: 300, version: 4 }),
    el("new", { x: 10, y: 10 }),
    el("gone", { version: 3 }), // восстановлен соавтором
    el("del", { isDeleted: true, version: 8 }),
  ];
  const plan = planAnimations(shown, merged, new Map(), 0, (id) => id === "drag");
  assert.deepEqual([...plan.keys()].sort(), ["gone", "new"]);
  const ap = plan.get("new")!;
  assert.equal(ap.kind, "appear");
  assert.equal(ap.dur, SMOOTH_APPEAR_MS);
  const f0 = frameElement(ap, 0).el;
  assert.equal(f0.opacity, 0);
  assert.ok(f0.width < 100 && f0.x > 10); // scale-in от центра
  const fe = frameElement(ap, SMOOTH_APPEAR_MS).el;
  assert.equal(fe.opacity, 100);
  // массово
  const many = Array.from({ length: SMOOTH_MAX_ELEMENTS + 1 }, (_, i) => el(`n${i}`));
  assert.equal(planAnimations(new Map(), many, new Map(), 0).size, 0);
});

test("smooth: идущая анимация продолжается, новая цель — цепочкой от текущего кадра", () => {
  const shown0 = new Map([["a", el("a")]]);
  const t1 = el("a", { x: 100, version: 2, versionNonce: 2 });
  const run = planAnimations(shown0, [t1], new Map(), 0);
  const mid = frameElement(run.get("a")!, SMOOTH_MOVE_MS / 2).el;
  // пришла та же ревизия (повторный pull) — продолжаем, не перезапускаем
  const same = planAnimations(new Map([["a", mid]]), [el("a", { x: 100, version: 2, versionNonce: 2 })], run, SMOOTH_MOVE_MS / 2);
  assert.equal(same.get("a")!.start, 0);
  // новая ревизия — от текущего кадра
  const t2 = el("a", { x: 300, version: 3, versionNonce: 5 });
  const chain = planAnimations(new Map([["a", mid]]), [t2], run, SMOOTH_MOVE_MS / 2);
  const c = chain.get("a")!;
  near(c.from.x, mid.x);
  assert.ok(c.dur > SMOOTH_MOVE_MS);
});

test("smooth: для сохранения кадры подменяются итогом; изменённый пользователем элемент — не подменяется", () => {
  const target = el("a", { x: 200, version: 5, versionNonce: 7 });
  const plan = planAnimations(new Map([["a", el("a")]]), [target], new Map(), 0);
  const frame = frameElement(plan.get("a")!, 50).el;
  assert.notEqual(frame.x, 200);
  const out = substituteTargets([frame, el("b")], plan);
  assert.equal(out[0], target);
  assert.equal(out[1].id, "b");
  // пользователь схватил объект посреди анимации — Excalidraw поднял version: оставляем его состояние
  const touched = { ...frame, x: 999, version: 6 };
  assert.equal(substituteTargets([touched], plan)[0], touched);
  // без анимаций — тот же массив
  const arr = [el("z")];
  assert.equal(substituteTargets(arr, new Map()), arr);
});

test("smooth: стрелка — точки интерполируются при той же длине", () => {
  const a0 = el("ar", { type: "arrow", points: [[0, 0], [100, 0]] });
  const a1 = el("ar", { type: "arrow", points: [[0, 0], [100, 100]], height: 100, version: 2 });
  const an = planAnimations(new Map([["ar", a0]]), [a1], new Map(), 0).get("ar")!;
  const f = frameElement(an, SMOOTH_MOVE_MS / 2).el;
  assert.ok(f.points![1][1] > 0 && f.points![1][1] < 100);
});
