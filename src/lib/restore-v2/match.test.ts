import test from "node:test";
import assert from "node:assert/strict";
import { checkArchiveName, hashCandidates, newMissing, planRestore, resolvePicks, stripPackRoot, type ArchiveEntry, type ManifestInfo } from "./match";
import { relinkEdits } from "./relink";

const ROOT = "Scenes/EP_01/SC5/SC5_Master.blend";
const RIG = "Library/3D/Characters/Vanya/Vanya_Rig.blend";
const GLAZKA = "Library/3D/Characters/Glazka/Glazka_rig.blend";

function server(files: Record<string, string>, dirs: string[] = []) {
  const kindOf = (rel: string) => (rel in files ? "file" : dirs.includes(rel) ? "dir" : null) as "file" | "dir" | null;
  const nameIndex = new Map<string, string[]>();
  for (const rel of Object.keys(files)) {
    if (/(^|\/)(back|backup|backups)\//i.test(rel)) continue;
    const k = rel.split("/").pop()!.toLowerCase();
    nameIndex.set(k, [...(nameIndex.get(k) || []), rel]);
  }
  const serverSha = new Map(Object.entries(files));
  return { kindOf, nameIndex, serverSha };
}

function entry(id: string, rel: string, sha: string, rejected?: string): ArchiveEntry {
  return { id, name: rel, rel: rejected ? "" : rel, size: 10, sha256: sha, rejected };
}

test("имена: traversal, абсолютные, симлинк, скрытые, запрещённые типы → отклонено", () => {
  assert.deepEqual(checkArchiveName("Library/a.blend"), { rel: "Library/a.blend" });
  assert.deepEqual(checkArchiveName("Data\\Library\\a.blend"), { rel: "Library/a.blend" });
  assert.ok("rejected" in checkArchiveName("../etc/passwd"));
  assert.ok("rejected" in checkArchiveName("Library/../../x.blend"));
  assert.ok("rejected" in checkArchiveName("/etc/passwd"));
  assert.ok("rejected" in checkArchiveName("C:\\Users\\a\\rig.blend"));
  assert.ok("rejected" in checkArchiveName("\\\\host\\d\\Data\\x.blend"));
  assert.ok("rejected" in checkArchiveName("Library/x.blend", { symlink: true }));
  assert.ok("rejected" in checkArchiveName(".vd-trash/t1/x.blend"));
  assert.ok("rejected" in checkArchiveName("Library/run.sh"));
  assert.ok("rejected" in checkArchiveName("Library/a:b.blend"));
  assert.equal(stripPackRoot("Pack/Library/a.blend", "Pack"), "Library/a.blend");
  assert.equal(stripPackRoot("Other/a.blend", "Pack"), null);
});

test("архив без изменений (с манифестом) → всё «без изменений», включая .blend с относительными путями", () => {
  const s = server({ [ROOT]: "srvroot", [RIG]: "srvrig", "Library/t.png": "png1" });
  const manifest: ManifestInfo = {
    root: ROOT,
    files: [ROOT, RIG, "Library/t.png"],
    hashes: { [ROOT]: { server: "srvroot", archive: "arcroot" }, [RIG]: { server: "srvrig", archive: "arcrig" }, "Library/t.png": { server: "png1", archive: "png1" } },
  };
  const rows = planRestore({
    entries: [entry("e0", "vd-links.json", "m"), entry("e1", ROOT, "arcroot"), entry("e2", RIG, "arcrig"), entry("e3", "Library/t.png", "png1")],
    manifest,
    rootRel: ROOT,
    ...s,
  });
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.action === "unchanged" && !r.checked));
});

test("изменённый риг по пути → «заменит»; изменён и на сервере после скачивания → конфликт", () => {
  const s = server({ [RIG]: "srvrig", [GLAZKA]: "srvglazka-NEW" });
  const manifest: ManifestInfo = {
    root: ROOT,
    files: [RIG, GLAZKA],
    hashes: { [RIG]: { server: "srvrig", archive: "arcrig" }, [GLAZKA]: { server: "srvglazka", archive: "arcglazka" } },
  };
  const rows = planRestore({ entries: [entry("e1", RIG, "edited"), entry("e2", GLAZKA, "edited2")], manifest, rootRel: ROOT, ...s });
  const rig = rows.find((r) => r.id === "e1")!;
  assert.equal(rig.action, "replace");
  assert.equal(rig.match, "path");
  assert.equal(rig.target, RIG);
  assert.equal(rig.oldSha256, "srvrig");
  assert.ok(rig.checked);
  const gl = rows.find((r) => r.id === "e2")!;
  assert.equal(gl.action, "conflict");
  assert.deepEqual(gl.candidates, [GLAZKA]);
  assert.equal(gl.checked, false);
});

test("в архиве без правок, а на сервере новее → «без изменений», не трогаем", () => {
  const s = server({ [RIG]: "srv2" });
  const manifest: ManifestInfo = { root: ROOT, files: [RIG], hashes: { [RIG]: { server: "srv1", archive: "arc" } } };
  const [row] = planRestore({ entries: [entry("e1", RIG, "arc")], manifest, rootRel: ROOT, ...s });
  assert.equal(row.action, "unchanged");
  assert.match(row.note || "", /новее/);
});

test("новый риг в корне архива: одно совпадение по имени → «заменит по имени» (Back не считается); ноль → «добавит» в папку главного", () => {
  const s = server({ [RIG]: "old", "Library/3D/Characters/Vanya/Back/Vanya_Rig.blend": "bak" });
  const rows = planRestore({ entries: [entry("e1", "vanya_rig.blend", "new"), entry("e2", "Brand_New_Rig.blend", "n2")], manifest: null, rootRel: ROOT, ...s });
  const a = rows.find((r) => r.id === "e1")!;
  assert.equal(a.action, "replace");
  assert.equal(a.match, "name");
  assert.equal(a.target, RIG);
  const b = rows.find((r) => r.id === "e2")!;
  assert.equal(b.action, "add");
  assert.equal(b.target, "Scenes/EP_01/SC5/Brand_New_Rig.blend");
});

test("путь из архива, которого нет на сервере: по имени; новый с папкой → «добавит» по пути архива", () => {
  const s = server({ [RIG]: "old" });
  const rows = planRestore({
    entries: [entry("e1", "MyRigs/Vanya_Rig.blend", "new"), entry("e2", "Library/3D/Props/Chair.blend", "c")],
    manifest: null,
    rootRel: ROOT,
    ...s,
  });
  assert.equal(rows.find((r) => r.id === "e1")!.target, RIG);
  const add = rows.find((r) => r.id === "e2")!;
  assert.equal(add.action, "add");
  assert.equal(add.target, "Library/3D/Props/Chair.blend");
});

test("дубль имени → конфликт, автоматически не подменяем; ручной выбор только из кандидатов", () => {
  const s = server({ "Library/A/Lenivus_rig.blend": "1", "Library/B/Lenivus_rig.blend": "2" });
  const rows = planRestore({ entries: [entry("e1", "Lenivus_rig.blend", "new")], manifest: null, rootRel: ROOT, ...s });
  const r = rows[0];
  assert.equal(r.action, "conflict");
  assert.equal(r.checked, false);
  assert.deepEqual(r.candidates, ["Library/A/Lenivus_rig.blend", "Library/B/Lenivus_rig.blend"]);
  const norm = (x: string) => x.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  // без выбора — не применяется (галочка снята по умолчанию)
  assert.equal(resolvePicks(rows, [], s.kindOf, norm).steps.length, 0);
  // галочка без цели — ошибка, а не подмена
  assert.equal(resolvePicks(rows, [{ id: "e1", apply: true }], s.kindOf, norm).errors.length, 1);
  // цель не из списка — ошибка
  assert.equal(resolvePicks(rows, [{ id: "e1", apply: true, target: "Scenes/x.blend" }], s.kindOf, norm).errors.length, 1);
  const ok = resolvePicks(rows, [{ id: "e1", apply: true, target: "Library/B/Lenivus_rig.blend" }], s.kindOf, norm);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.steps[0].target, "Library/B/Lenivus_rig.blend");
  assert.equal(ok.steps[0].kind, "replace");
  assert.equal(ok.steps[0].match, "manual");
  const add = resolvePicks(rows, [{ id: "e1", apply: true, addDir: "Library/C" }], s.kindOf, norm);
  assert.equal(add.steps[0].target, "Library/C/Lenivus_rig.blend");
  assert.equal(add.steps[0].kind, "add");
});

test("отклонённые и папка-на-месте-файла в превью, применить их нельзя", () => {
  const s = server({}, ["Library/Dir.blend"]);
  const rows = planRestore({
    entries: [entry("e1", "../evil.blend", "x", "выход за папку (..) — вне Data"), entry("e2", "Library/Dir.blend", "y")],
    manifest: null,
    rootRel: ROOT,
    ...s,
  });
  assert.ok(rows.every((r) => r.action === "rejected" && !r.checked));
  const res = resolvePicks(rows, [{ id: "e1", apply: true }], s.kindOf, (x) => x);
  assert.equal(res.steps.length, 0);
  assert.equal(res.errors.length, 1);
});

test("две записи архива на одну цель → обе конфликт; Global по умолчанию снят", () => {
  const s = server({ [RIG]: "old", "Global/mat.blend": "g" });
  const rows = planRestore({
    entries: [entry("e1", "a/Vanya_Rig.blend", "n1"), entry("e2", "b/Vanya_Rig.blend", "n2"), entry("e3", "Global/mat.blend", "g2")],
    manifest: null,
    rootRel: ROOT,
    ...s,
  });
  assert.equal(rows.filter((r) => r.action === "conflict").length, 2);
  const g = rows.find((r) => r.id === "e3")!;
  assert.equal(g.action, "replace");
  assert.equal(g.checked, false);
});

test("hashCandidates: цели по пути и единственные по имени", () => {
  const s = server({ [RIG]: "old", "Library/A/x.blend": "1", "Library/B/x.blend": "2" });
  const list = hashCandidates({ entries: [entry("e1", "Vanya_Rig.blend", "n"), entry("e2", "x.blend", "n")], manifest: null, rootRel: ROOT, kindOf: s.kindOf, nameIndex: s.nameIndex });
  assert.deepEqual(list, [RIG]);
});

test("newMissing: только новые", () => {
  assert.deepEqual(newMissing(["a", "B"], ["b", "c"]), ["c"]);
});

test("перепривязка: риг по имени из корня архива — пути к текстурам пересчитаны от нового места; путь ноутбука → по имени", () => {
  const placed = new Map([["vanya_rig.blend", RIG]]);
  const exists = (rel: string) => rel === "Library/3D/Characters/Vanya/Textures/skin.png";
  const byName = (n: string) => (n.toLowerCase() === "skin.png" ? "Library/3D/Characters/Vanya/Textures/skin.png" : "");
  const { edits, unresolved } = relinkEdits(
    [
      { type: "images", name: "skin", filepath: "//Textures/skin.png" },
      { type: "images", name: "laptop", filepath: "C:\\Users\\me\\Desktop\\skin.png" },
      { type: "images", name: "studio", filepath: "\\\\WIN-IG5P3PA35H3\\d\\Data\\Library\\x.png" },
      { type: "images", name: "lost", filepath: "C:\\tmp2\\nothing.png" },
    ],
    "Vanya_Rig.blend",
    RIG,
    { placed, exists, byName },
  );
  // //Textures/skin.png от нового места рига указывает туда же — правка не нужна; путь ноутбука переписан.
  assert.deepEqual(edits.map((e) => [e.name, e.to]), [["laptop", "//Textures/skin.png"]]);
  assert.deepEqual(unresolved, ["C:\\tmp2\\nothing.png"]);
});

test("перепривязка: мастер-сцена на своём месте, риг возвращён по пути — правок нет", () => {
  const placed = new Map([[RIG.toLowerCase(), RIG], [ROOT.toLowerCase(), ROOT]]);
  const { edits } = relinkEdits(
    [{ type: "libraries", name: "Vanya_Rig.blend", filepath: "//../../../Library/3D/Characters/Vanya/Vanya_Rig.blend" }],
    ROOT,
    ROOT,
    { placed, exists: () => true, byName: () => "" },
  );
  assert.equal(edits.length, 0);
});

test("перепривязка: .blend перенесён в другую папку (конфликт → вручную) — относительный путь к ригу пересчитан", () => {
  const placed = new Map([[RIG.toLowerCase(), RIG]]);
  const { edits } = relinkEdits(
    [{ type: "libraries", name: "Vanya_Rig.blend", filepath: "//../../../Library/3D/Characters/Vanya/Vanya_Rig.blend" }],
    ROOT,
    "Scenes/EP_01/SC5/alt/SC5_Master.blend",
    { placed, exists: () => true, byName: () => "" },
  );
  assert.equal(edits.length, 1);
  assert.equal(edits[0].to, "//../../../../Library/3D/Characters/Vanya/Vanya_Rig.blend");
});

test("мусор архива: .blend1/.blend2, __MACOSX, Thumbs.db — пропускаем", async () => {
  const { isJunkEntry } = await import("./match");
  assert.ok(isJunkEntry("Library/Vanya/Vanya_Rig.blend1"));
  assert.ok(isJunkEntry("x.blend2"));
  assert.ok(isJunkEntry("__MACOSX/._a.blend"));
  assert.ok(isJunkEntry("Library/Thumbs.db"));
  assert.ok(!isJunkEntry("Library/Vanya/Vanya_Rig.blend"));
});

test("перепривязка: риг из корня архива с путём «//../…» (вышел за архив) → по уникальному имени от нового места", () => {
  const { edits } = relinkEdits(
    [{ type: "images", name: "skin", filepath: "//../Vanya/Textures/skin.png" }],
    "Brand_New_Rig.blend",
    "Scenes/EP_01/SC5/Brand_New_Rig.blend",
    { placed: new Map(), exists: () => false, byName: (n) => (n === "skin.png" ? "Library/3D/Characters/Vanya/Textures/skin.png" : "") },
  );
  assert.equal(edits.length, 1);
  assert.equal(edits[0].to, "//../../../Library/3D/Characters/Vanya/Textures/skin.png");
});
