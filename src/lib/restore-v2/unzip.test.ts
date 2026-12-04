import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "child_process";
import { mkdtemp, readdir } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { checkArchiveName } from "./match";

const SCRIPT = path.join(process.cwd(), "scripts", "restore-unzip.py");

test("restore-unzip.py: traversal/абсолютный/симлинк/zip-bomb не распаковываются по путям; лимит объёма", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vd-unzip-"));
  const zip = path.join(dir, "evil.zip");
  execFileSync("python3", [
    "-c",
    [
      "import zipfile, stat, sys",
      "z = zipfile.ZipFile(sys.argv[1], 'w')",
      "z.writestr('vd-links.json', '{}')",
      "z.writestr('../evil.blend', 'x')",
      "z.writestr('Library/ok.blend', 'ok')",
      "zi = zipfile.ZipInfo('Library/link.blend'); zi.create_system = 3; zi.external_attr = (stat.S_IFLNK | 0o777) << 16",
      "z.writestr(zi, '/etc/passwd')",
      "zi = zipfile.ZipInfo('bomb.bin'); zi.compress_type = zipfile.ZIP_DEFLATED",
      "z.writestr(zi, b'\\0' * (80 * 1024 * 1024))",
      "z.close()",
    ].join("\n"),
    zip,
  ]);
  const out = path.join(dir, "out");
  const res = JSON.parse(execFileSync("python3", [SCRIPT, zip, out, String(10 ** 9), "20000", "200"]).toString()) as {
    ok: boolean;
    entries: { id: string; name: string; sha256?: string; symlink?: boolean; reject?: string }[];
  };
  assert.equal(res.ok, true);
  const by = new Map(res.entries.map((e) => [e.name, e]));
  assert.equal(by.get("Library/link.blend")?.symlink, true);
  assert.match(by.get("bomb.bin")?.reject || "", /zip-bomb/);
  assert.ok("rejected" in checkArchiveName("../evil.blend"));
  // распаковано плоско по id — ни одного пути из архива на диске
  const files = await readdir(out);
  assert.ok(files.every((f) => /^e\d+$/.test(f)));
  assert.ok(!files.includes(by.get("Library/link.blend")!.id));
  assert.ok(!files.includes(by.get("bomb.bin")!.id));
  // лимит распакованного объёма
  let failed = false;
  try {
    execFileSync("python3", [SCRIPT, zip, path.join(dir, "out2"), "1000", "20000", "200"], { stdio: "pipe" });
  } catch (e) {
    failed = true;
    assert.match(String((e as { stdout?: Buffer }).stdout || ""), /too big/);
  }
  assert.ok(failed);
});
