import assert from "node:assert/strict";
import { test } from "node:test";
import { isOfficeWorkday } from "@/lib/holiday-days";
import {
  FREEZE_DAYS,
  addDays,
  assigneesFor,
  legacyCleanSlot,
  legacyTrashIndex,
  normalizeStart,
  pendingEpoch,
  planEpochSync,
  type DutyEpoch,
  type DutyKind,
} from "@/lib/duty-rotation";
import { cleanSlotIndex, isCleanDay, pickByWorkday, pickCleanPair, workdayIndex, type DutyPerson } from "@/lib/duty";

const TODAY = "2026-12-02"; // среда
const person = (id: string): DutyPerson => ({ id, name: id, lastName: id, firstName: "", photoFileId: "" });
const MEN = ["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8"]; // по алфавиту, как dutyRoster
const WOMEN = ["w1", "w2", "w3", "w4", "w5", "w6", "w7"];

/** Мини-«БД» эпох: применяет план так же, как applyEpochPlan в duty.ts. */
function sync(epochs: DutyEpoch[], kind: DutyKind, eligible: string[], today: string): DutyEpoch[] {
  const plan = planEpochSync(kind, epochs, eligible, today);
  if (plan.action === "none") return epochs;
  if (plan.action === "replace") return [...epochs.filter((e) => e.startYmd < plan.epoch.startYmd), plan.epoch];
  return [...epochs, plan.epoch];
}

function trashPlan(epochs: DutyEpoch[], eligible: string[], from: string, days: number) {
  const set = new Set(eligible);
  const out: [string, string | null][] = [];
  for (let i = 0; i < days; i++) {
    const ymd = addDays(from, i);
    if (!isOfficeWorkday(ymd)) continue;
    out.push([ymd, assigneesFor("trash", epochs, ymd, set)[0] ?? null]);
  }
  return out;
}

function cleanPlan(epochs: DutyEpoch[], eligible: string[], from: string, days: number) {
  const set = new Set(eligible);
  const out: [string, string[]][] = [];
  for (let i = 0; i < days; i++) {
    const ymd = addDays(from, i);
    if (!isCleanDay(ymd)) continue;
    out.push([ymd, assigneesFor("clean", epochs, ymd, set)]);
  }
  return out;
}

/** Прежняя формула (до эпох) на тех же данных. */
function legacyTrash(roster: string[], from: string, days: number) {
  const r = roster.map(person);
  const out: [string, string | null][] = [];
  for (let i = 0; i < days; i++) {
    const ymd = addDays(from, i);
    if (!isOfficeWorkday(ymd)) continue;
    out.push([ymd, pickByWorkday(r, ymd)?.id ?? null]);
  }
  return out;
}

const FROM = "2026-11-30"; // понедельник текущей недели

test("стартовая эпоха в точности повторяет график «как сейчас» (мусор и уборка)", () => {
  const t = sync([], "trash", MEN, TODAY);
  const c = sync([], "clean", WOMEN, TODAY);
  assert.equal(t.length, 1);
  assert.equal(t[0].startYmd, "2026-11-30");
  assert.deepEqual(trashPlan(t, MEN, FROM, 33), legacyTrash(MEN, FROM, 33));
  const w = WOMEN.map(person);
  for (const [ymd, ids] of cleanPlan(c, WOMEN, FROM, 33)) {
    assert.deepEqual(ids, pickCleanPair(w, ymd).map((p) => p.id), ymd);
  }
  // старая формула до границы ISO-года (04.01.2027 она обнулялась) — дальше эпоха идёт непрерывно
  // и формулы в модуле совпадают с duty.ts
  assert.equal(legacyTrashIndex("2026-12-02"), workdayIndex("2026-12-02"));
  assert.equal(legacyCleanSlot("2026-12-04"), cleanSlotIndex("2026-12-04"));
});

test("повторная проверка без изменений состава ничего не создаёт", () => {
  const t = sync([], "trash", MEN, TODAY);
  assert.equal(planEpochSync("trash", t, MEN, TODAY).action, "none");
  assert.equal(planEpochSync("trash", t, [...MEN].reverse(), "2026-12-10").action, "none");
  assert.equal(planEpochSync("trash", [], [], TODAY).action, "none");
});

test("добавили сотрудника: ближайшие 14 дней не изменились, а по старой формуле поменялись бы", () => {
  const before = sync([], "trash", MEN, TODAY);
  const men2 = [...MEN, "m4a"].sort(); // новый по алфавиту в середине списка
  const after = sync(before, "trash", men2, TODAY);
  assert.equal(after.length, 2);
  assert.equal(after[1].startYmd, addDays(TODAY, FREEZE_DAYS));
  const was = trashPlan(before, MEN, TODAY, FREEZE_DAYS);
  const now = trashPlan(after, men2, TODAY, FREEZE_DAYS);
  assert.equal(was.length, 10);
  assert.deepEqual(now, was);
  // контроль: прежняя формула перетасовала бы эти же дни
  const old = legacyTrash(MEN, TODAY, FREEZE_DAYS);
  const oldAfter = legacyTrash(men2, TODAY, FREEZE_DAYS);
  assert.notDeepEqual(oldAfter, old);
  assert.ok(oldAfter.filter(([, id], i) => id !== old[i][1]).length >= 5);
});

test("новый сотрудник встаёт в очередь только после 14 дней, первым", () => {
  const before = sync([], "trash", MEN, TODAY);
  const men2 = [...MEN, "m4a"].sort();
  const after = sync(before, "trash", men2, TODAY);
  const all = trashPlan(after, men2, TODAY, 60);
  const start = after[1].startYmd;
  assert.ok(all.every(([ymd, id]) => id !== "m4a" || ymd >= start), "до старта новой эпохи его нет");
  const firstNew = all.find(([ymd]) => ymd >= start);
  assert.equal(firstNew?.[1], "m4a");
  assert.ok(all.some(([ymd, id]) => id === "m4a" && ymd >= start));
  // подсказка на странице: до старта видно, кто встанет в очередь
  const pend = pendingEpoch(after, TODAY);
  assert.deepEqual(pend?.added, ["m4a"]);
  assert.equal(pend?.epoch.startYmd, start);
  assert.equal(pendingEpoch(after, start), null);
});

test("ротация продолжается от последнего зафиксированного, а не с нуля", () => {
  const before = sync([], "trash", MEN, TODAY);
  const men2 = [...MEN, "m0"].sort();
  const after = sync(before, "trash", men2, TODAY);
  const start = after[1].startYmd;
  // кто был бы следующим в старой очереди на день старта
  const oldNext = assigneesFor("trash", before, start, new Set(MEN))[0];
  const seq = trashPlan(after, men2, start, 40).map(([, id]) => id);
  assert.equal(seq[0], "m0"); // новый — первым
  assert.equal(seq[1], oldNext); // дальше — тот, кто и так шёл следующим
  // дальше порядок тот же, что и в старой очереди (без новичка), по кругу и без пропусков людей;
  // новичок встаёт в очередь в каждом круге ровно один раз
  const oldSeq = trashPlan(before, MEN, start, 40).map(([, id]) => id);
  const rest = seq.filter((id) => id !== "m0");
  assert.deepEqual(rest.slice(0, oldSeq.length - 4), oldSeq.slice(0, oldSeq.length - 4));
  assert.equal(seq.slice(0, 9).filter((id) => id === "m0").length, 1);
  assert.notEqual(seq[1], MEN[0], "не сброс на начало списка");
});

test("ручная подмена на день сохраняется при смене состава", () => {
  const overrides = { "2026-12-09": { trash: "m8" }, "2026-12-22": { trash: "m1" } };
  const before = sync([], "trash", MEN, TODAY);
  const men2 = [...MEN, "m4a"].sort();
  const after = sync(before, "trash", men2, TODAY);
  const r1 = MEN.map(person);
  const r2 = men2.map(person);
  assert.equal(pickByWorkday(r1, "2026-12-09", overrides, before)?.id, "m8");
  assert.equal(pickByWorkday(r2, "2026-12-09", overrides, after)?.id, "m8"); // внутри 14 дней
  assert.equal(pickByWorkday(r2, "2026-12-22", overrides, after)?.id, "m1"); // после 14 дней
  // подмена на человека, которого уже нет в составе, не ломает день: берётся очередь
  assert.ok(pickByWorkday(MEN.filter((x) => x !== "m8").map(person), "2026-12-09", overrides, before));
});

test("уволенный заменяется только в своём слоте, остальные дни не двигаются", () => {
  const epochs = sync([], "trash", MEN, TODAY);
  const left = MEN.filter((x) => x !== "m3");
  const was = trashPlan(epochs, MEN, TODAY, FREEZE_DAYS);
  const now = trashPlan(epochs, left, TODAY, FREEZE_DAYS);
  assert.equal(now.length, was.length);
  let replaced = 0;
  now.forEach(([ymd, id], i) => {
    assert.ok(id !== "m3", `уволенного нет в ${ymd}`);
    if (was[i][1] === "m3") {
      replaced++;
      assert.ok(id && left.includes(id));
    } else assert.equal(id, was[i][1], `${ymd} не должен был измениться`);
  });
  assert.equal(replaced, was.filter(([, id]) => id === "m3").length);
  assert.ok(replaced >= 1);
  // замена не равна соседям по очереди (если есть кем заменить)
  const days = now.map(([, id]) => id);
  days.forEach((id, i) => { if (i > 0) assert.notEqual(id, days[i - 1]); });
  // состав обновился: через 14 дней очередь уже без него, замены больше не нужны
  const after = sync(epochs, "trash", left, TODAY);
  const later = trashPlan(after, left, after[1].startYmd, 40);
  assert.ok(later.every(([, id]) => id !== "m3"));
  assert.ok(later.every(([, id]) => id !== null));
});

test("уборка: пара из двух разных, вт и пт; добавили — 14 дней те же, новая встаёт в пару после", () => {
  const before = sync([], "clean", WOMEN, TODAY);
  const w2 = [...WOMEN, "w3a"].sort();
  const after = sync(before, "clean", w2, TODAY);
  const was = cleanPlan(before, WOMEN, TODAY, FREEZE_DAYS);
  const now = cleanPlan(after, w2, TODAY, FREEZE_DAYS);
  assert.equal(was.length, 4); // 2 вторника + 2 пятницы
  assert.deepEqual(now, was);
  for (const [ymd, ids] of cleanPlan(after, w2, TODAY, 90)) {
    assert.equal(new Set(ids).size, 2, ymd);
    assert.ok([2, 5].includes(new Date(ymd + "T00:00:00Z").getUTCDay()));
    if (ymd < after[1].startYmd) assert.ok(!ids.includes("w3a"));
  }
  const first = cleanPlan(after, w2, after[1].startYmd, 10)[0];
  assert.ok(first[1].includes("w3a"));
  // продолжение: вторая в паре — та, кто и так шла следующей
  const oldNext = assigneesFor("clean", before, first[0], new Set(WOMEN))[0];
  assert.deepEqual(first[1], ["w3a", oldNext]);
});

test("уборка: уволенная заменяется одна, напарница остаётся на месте", () => {
  const epochs = sync([], "clean", WOMEN, TODAY);
  const left = WOMEN.filter((x) => x !== "w2");
  const was = cleanPlan(epochs, WOMEN, TODAY, 30);
  const now = cleanPlan(epochs, left, TODAY, 30);
  now.forEach(([ymd, ids], i) => {
    assert.ok(!ids.includes("w2"));
    assert.equal(new Set(ids).size, 2, ymd);
    const kept = was[i][1].filter((x) => x !== "w2");
    for (const k of kept) assert.ok(ids.includes(k), `${ymd}: ${k} должна остаться`);
  });
  assert.ok(was.some(([, ids]) => ids.includes("w2")));
});

test("праздники РФ и выходные учитываются как раньше: в праздник и выходной дежурных нет, очередь не сдвигается", () => {
  const epochs = sync([], "trash", MEN, "2026-11-02");
  const set = new Set(MEN);
  assert.equal(isOfficeWorkday("2026-11-04"), false);
  // pickByWorkday как и раньше возвращает null в праздник и выходной
  const r = MEN.map(person);
  assert.equal(pickByWorkday(r, "2026-11-04", {}, epochs), null);
  assert.equal(pickByWorkday(r, "2026-11-07", {}, epochs), null);
  assert.equal(pickByWorkday(r, "2026-11-08", {}, epochs), null);
  // человек 3 ноября и 5 ноября — соседи по очереди через пропущенный праздник, как в старой формуле
  const a = assigneesFor("trash", epochs, "2026-11-03", set)[0];
  const b = assigneesFor("trash", epochs, "2026-11-05", set)[0];
  assert.equal(MEN.indexOf(b), (MEN.indexOf(a) + 2) % MEN.length);
  assert.equal(pickByWorkday(r, "2026-11-05")?.id, b);
  // старт новой эпохи, попавший на выходной, переносится на ближайший слот
  assert.equal(normalizeStart("trash", "2026-12-12"), "2026-12-14");
  assert.equal(normalizeStart("clean", "2026-12-12"), "2026-12-15");
  assert.equal(normalizeStart("clean", "2026-12-16"), "2026-12-18");
});

test("второе изменение состава, пока первое ещё не вступило: прежние 14 дней не меняются, первый новичок остаётся в очереди", () => {
  const e0 = sync([], "trash", MEN, TODAY);
  const men1 = [...MEN, "m4a"].sort();
  const e1 = sync(e0, "trash", men1, TODAY);
  const day2 = "2026-12-08";
  const men2 = [...men1, "m6a"].sort();
  const e2 = sync(e1, "trash", men2, day2);
  assert.equal(e2.length, 3);
  // всё, что было видно на 8-е число на ближайшие 14 дней, осталось как есть
  assert.deepEqual(trashPlan(e2, men2, day2, FREEZE_DAYS), trashPlan(e1, men1, day2, FREEZE_DAYS));
  assert.equal(e2[2].startYmd, addDays(day2, FREEZE_DAYS));
  const later = trashPlan(e2, men2, e2[2].startYmd, 40).map(([, id]) => id);
  assert.equal(later[0], "m6a");
  assert.ok(later.includes("m4a"));
  // в тот же день ещё одно изменение перезаписывает ожидающую эпоху, а не плодит новые
  const men3 = [...men2, "m9"].sort();
  const e3 = sync(e2, "trash", men3, day2);
  assert.equal(e3.length, 3);
  assert.ok(e3[2].order.includes("m9") && e3[2].order.includes("m6a"));
  assert.deepEqual(trashPlan(e3, men3, day2, FREEZE_DAYS), trashPlan(e1, men1, day2, FREEZE_DAYS));
});

test("через Новый год очередь не сбрасывается (раньше номер недели ISO обнулялся)", () => {
  const e = sync([], "trash", MEN, "2026-12-21");
  const seq = trashPlan(e, MEN, "2026-12-21", 40).filter(([ymd]) => isOfficeWorkday(ymd));
  // все дни рабочие подряд: каждый следующий — следующий по очереди (с учётом пропуска на праздничные дни)
  let prevIdx = -1;
  let prevYmd = "";
  for (const [ymd, id] of seq) {
    const idx = MEN.indexOf(id as string);
    if (prevIdx >= 0) {
      const gap = [...Array(40).keys()].filter((k) => addDays(prevYmd, k + 1) <= ymd && new Date(addDays(prevYmd, k + 1) + "T00:00:00Z").getUTCDay() % 6 !== 0).length;
      assert.equal(idx, (prevIdx + gap) % MEN.length, `${prevYmd} → ${ymd}`);
    }
    prevIdx = idx;
    prevYmd = ymd;
  }
});

test("пустой состав и одиночный сотрудник не ломают график", () => {
  assert.deepEqual(assigneesFor("trash", [], TODAY, new Set()), []);
  const one = sync([], "clean", ["w1"], TODAY);
  assert.deepEqual(cleanPlan(one, ["w1"], TODAY, 10).map(([, ids]) => ids), [["w1"], ["w1"], ["w1"]].slice(0, cleanPlan(one, ["w1"], TODAY, 10).length));
  const none = sync(one, "clean", [], TODAY);
  assert.deepEqual(cleanPlan(none, [], addDays(TODAY, 20), 10).map(([, ids]) => ids.length), [0, 0, 0].slice(0, cleanPlan(none, [], addDays(TODAY, 20), 10).length));
  // все ушли из состава, а эпоха ещё старая: слот пуст, а не падение
  assert.deepEqual(assigneesFor("trash", sync([], "trash", MEN, TODAY), "2026-12-03", new Set()), []);
});
