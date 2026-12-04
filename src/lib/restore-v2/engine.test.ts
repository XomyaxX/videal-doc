import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, symlink, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { createHash } from "crypto";
import { applySteps, precheckSteps, RestoreFailed, type StagedStep } from "./engine";
import { safeTargetAbs, VERSIONS_DIR } from "./fsops";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function setup() {
  const base = await mkdtemp(path.join(tmpdir(), "vd-restore-"));
  const data = path.join(base, "Data");
  const stage = path.join(base, "stage");
  await mkdir(path.join(data, "Library/Vanya"), { recursive: true });
  await mkdir(path.join(data, "Library/Glazka"), { recursive: true });
  await mkdir(stage, { recursive: true });
  await writeFile(path.join(data, "Library/Vanya/Vanya_Rig.blend"), "OLD-VANYA");
  await writeFile(path.join(data, "Library/Glazka/Glazka_rig.blend"), "OLD-GLAZKA");
  const step = async (id: string, target: string, content: string, kind: "replace" | "add", old: string): Promise<StagedStep> => {
    const src = path.join(stage, id);
    await writeFile(src, content);
    return { id, archRel: target, target, kind, match: "path", oldSha256: old ? sha(old) : "", sha256: sha(content), size: content.length, srcAbs: src, newSha256: sha(content), newSize: content.length };
  };
  return { base, data, stage, step };
}

test("применение: старая версия в .vd-versions, новая на месте, добавленный файл создан", async () => {
  const { data, step } = await setup();
  const steps = [
    await step("e1", "Library/Vanya/Vanya_Rig.blend", "NEW-VANYA", "replace", "OLD-VANYA"),
    await step("e2", "Library/Props/Chair.blend", "CHAIR", "add", ""),
  ];
  assert.deepEqual(await precheckSteps(data, steps, 0), []);
  const applied = await applySteps({ dataRoot: data, runId: "r1", steps });
  assert.equal(await readFile(path.join(data, "Library/Vanya/Vanya_Rig.blend"), "utf8"), "NEW-VANYA");
  assert.equal(await readFile(path.join(data, "Library/Props/Chair.blend"), "utf8"), "CHAIR");
  const v = applied[0];
  assert.ok(v.versionId);
  assert.equal(v.oldSha256, sha("OLD-VANYA"));
  assert.equal(await readFile(path.join(data, v.storedRel), "utf8"), "OLD-VANYA");
  // во временных файлах ничего не осталось
  assert.deepEqual((await readdir(path.join(data, "Library/Vanya"))).filter((n) => n.includes("vd-restore")), []);
});

test("сбой посреди применения → откат всех уже заменённых и добавленных, ничего не удалено", async () => {
  const { data, step } = await setup();
  const steps = [
    await step("e1", "Library/Vanya/Vanya_Rig.blend", "NEW-VANYA", "replace", "OLD-VANYA"),
    await step("e2", "Library/Props/Chair.blend", "CHAIR", "add", ""),
    await step("e3", "Library/Glazka/Glazka_rig.blend", "NEW-GLAZKA", "replace", "OLD-GLAZKA"),
  ];
  await assert.rejects(
    applySteps({ dataRoot: data, runId: "r2", steps, fault: (i) => { if (i === 1) throw new Error("сбой диска"); } }),
    (e: unknown) => e instanceof RestoreFailed && e.rolledBack === 2 && e.rollbackErrors.length === 0,
  );
  assert.equal(await readFile(path.join(data, "Library/Vanya/Vanya_Rig.blend"), "utf8"), "OLD-VANYA");
  assert.equal(await readFile(path.join(data, "Library/Glazka/Glazka_rig.blend"), "utf8"), "OLD-GLAZKA");
  await assert.rejects(readFile(path.join(data, "Library/Props/Chair.blend")));
  // добавленный файл не удалён, а перенесён в .vd-versions/<run>-rolled-back
  assert.equal(await readFile(path.join(data, VERSIONS_DIR, "r2-rolled-back", "Chair.blend"), "utf8"), "CHAIR");
});

test("файл изменился после превью → стоп до первой записи", async () => {
  const { data, step } = await setup();
  const steps = [await step("e1", "Library/Vanya/Vanya_Rig.blend", "NEW", "replace", "OLD-VANYA")];
  await writeFile(path.join(data, "Library/Vanya/Vanya_Rig.blend"), "SOMEONE-SAVED");
  const pre = await precheckSteps(data, steps, 0);
  assert.equal(pre.length, 1);
  assert.match(pre[0], /изменился после превью/);
  await assert.rejects(applySteps({ dataRoot: data, runId: "r3", steps }));
  assert.equal(await readFile(path.join(data, "Library/Vanya/Vanya_Rig.blend"), "utf8"), "SOMEONE-SAVED");
});

test("симлинк: цель-симлинк и папка-симлинк наружу Data — отказ", async () => {
  const { base, data } = await setup();
  const outside = path.join(base, "outside");
  await mkdir(outside, { recursive: true });
  await writeFile(path.join(outside, "secret.blend"), "S");
  await symlink(path.join(outside, "secret.blend"), path.join(data, "Library/link.blend"));
  await symlink(outside, path.join(data, "Library/out"));
  await assert.rejects(safeTargetAbs(data, "Library/link.blend"), /симлинк/);
  await assert.rejects(safeTargetAbs(data, "Library/out/new.blend"), /вне Data/);
  await assert.rejects(safeTargetAbs(data, "../x.blend"));
});
