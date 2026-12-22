// Replay only the reviewed replacement. Do not execute arbitrary model answers.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

if (!process.argv[2]) throw Error("Supply the pinned date-fns checkout");
const base = resolve(process.argv[2]);
const records = JSON.parse(readFileSync(new URL("usage.json", import.meta.url), "utf8"));
const matcher = "src/locale/de/_lib/match/index.ts";
const original = readFileSync(join(base, matcher), "utf8");
const expected = original.replace("januar|februar", "januar|jänner|februar");
assert.notEqual(expected, original);
assert.equal(records.length, 4);
const temp = mkdtempSync(join(tmpdir(), "dates-replay-"));
try {
  cpSync(join(base, "src"), join(temp, "src"), { recursive: true });
  cpSync(join(base, "package.json"), join(temp, "package.json"));
  cpSync(new URL("cases.mjs", import.meta.url), join(temp, "cases.mjs"));
  for (const row of [null, ...records]) {
    if (row) {
      const { edits } = JSON.parse(row.answer);
      assert.equal(edits.length, 1);
      const [edit] = edits;
      assert.equal(edit.file, matcher);
      assert.equal(original.split(edit.before).length, 2);
      assert.equal(original.replace(edit.before, edit.after), expected);
      writeFileSync(join(temp, matcher), expected);
    }
    const run = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), "cases.mjs"],
      { cwd: temp, encoding: "utf8" });
    assert.equal(run.status, row ? 0 : 1, run.stderr);
    assert.equal(run.stdout.trim().split("\n").length, 10);
    assert.ok(run.stdout.trim().endsWith(row ? "Failures 0" : "Failures 3"));
    console.log(row ? row.phase + " " + row.arm : "original", run.stdout.trim().split("\n").at(-1));
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
