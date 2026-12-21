import { expect, it } from "vitest";
import { resolveContextExcerpts } from "../src/context-excerpts.js";

it("keeps a referenced helper and drops an unrelated private function", () => {
  const source = [
    "function required() { return 1; }",
    "function unrelated() { return 2; }",
    "export function retry() { return required(); }",
  ].join("\n");
  const excerpts = resolveContextExcerpts(new Map([["retry.ts", source]]), ["retry.ts"], "change retry").byFile.get("retry.ts")!;
  expect(excerpts.map(({ startLine, endLine, source }) => [startLine, endLine, source])).toEqual([
    [1, 1, "function required() { return 1; }"],
    [3, 3, "export function retry() { return required(); }"],
  ]);
});

it.each([
  ["retry.ts", "export function retry( {"],
  ["retry.ts", "function retry() {}"],
  ["retry.js", "function helper() {}\nexport const retry = eval('helper()');"],
  ["retry.py", "def retry(): pass"],
  ["retry.ts", "import * as options from './options.js';\nexport const retry = () => options.delay;"],
  ["retry.ts", "export const retry = () => import('./options.js');"],
])("keeps the whole file when slicing is uncertain (%s)", (file, source) => {
  expect(resolveContextExcerpts(new Map([[file, source]]), [file], "change retry").byFile.get(file)).toEqual([
    expect.objectContaining({ path: file, startLine: 1, source }),
  ]);
});

it("resolves a helper and its type through renamed imports and re-exports", () => {
  const files = new Map([
    ["policy.ts", "import { delay as wait, type Options } from './api.js';\nexport const retry = (opts: Options) => wait(opts);"],
    ["api.ts", "export { compute as delay, type Options } from './timing.js';"],
    ["timing.ts", [
      "export type Options = { ms: number };",
      "export function compute(opts: Options) { return opts.ms; }",
      "export function unrelated() { return 0; }",
    ].join("\n")],
  ]);
  const { byFile: excerpts } = resolveContextExcerpts(files, ["policy.ts"], "change retry");
  expect(excerpts.get("api.ts")?.[0].source).toContain("compute as delay");
  expect(excerpts.get("timing.ts")).toEqual([expect.objectContaining({
    startLine: 1,
    endLine: 2,
    source: "export type Options = { ms: number };\nexport function compute(opts: Options) { return opts.ms; }",
  })]);
});

it.each([
  ["./missing.js", "delay", "could not be resolved from policy.ts"],
  ["./timing.js", "missing", "name missing could not be resolved"],
])("keeps whole files on unresolved local references (%s, %s)", (specifier, name, reason) => {
  const files = new Map([
    ["policy.ts", `import { ${name} } from '${specifier}';\nexport const retry = () => ${name}();`],
    ["timing.ts", "export function delay() { return 1; }\nexport function unrelated() { return 2; }"],
  ]);
  const { byFile: excerpts, resolution } = resolveContextExcerpts(files, ["policy.ts"], "change retry");
  expect(resolution).toBe("whole-file-fallback");
  for (const [file, source] of files) {
    expect(excerpts.get(file)).toEqual([expect.objectContaining({ source, prerequisiteIds: [], reason: expect.stringContaining(reason) })]);
  }
});

it("deduplicates helpers shared through a cycle", () => {
  const files = new Map([
    ["policy.ts", "import { delay } from './timing.js';\nexport const retry = () => [delay(1), delay(2)];"],
    ["timing.ts", "import { limit } from './limit.js';\nexport function delay(n: number): number { return n ? limit(n - 1) : 0; }"],
    ["limit.ts", "import { delay } from './timing.js';\nexport function limit(n: number): number { return delay(n); }"],
  ]);
  const { byFile: excerpts } = resolveContextExcerpts(files, ["policy.ts"], "change retry");
  const [policy] = excerpts.get("policy.ts")!;
  const [delay] = excerpts.get("timing.ts")!;
  const [limit] = excerpts.get("limit.ts")!;
  expect(delay.source).toBe(files.get("timing.ts"));
  expect(limit.source).toBe(files.get("limit.ts"));
  expect(policy.prerequisiteIds).toEqual([delay.id]);
  expect(delay.prerequisiteIds).toEqual([limit.id]);
  expect(limit.prerequisiteIds).toEqual([delay.id]);
});

it("follows a type-only reference to a declaration file", () => {
  const files = new Map([
    ["policy.ts", "import type { Options } from './types.js';\nexport function retry(opts: Options) { return opts.ms; }"],
    ["types.d.ts", "export interface Options { ms: number; }\nexport interface Unused { label: string; }"],
  ]);
  const { byFile: excerpts } = resolveContextExcerpts(files, ["policy.ts"], "change retry");
  expect(excerpts.get("types.d.ts")).toEqual([expect.objectContaining({
    startLine: 1,
    endLine: 1,
    source: "export interface Options { ms: number; }",
  })]);
});

it("links separate excerpts in a file when the retained declaration calls a local helper", () => {
  const sources = new Map([["retry.js", [
    "function delay() { return 1; }",
    "function unused() { return 2; }",
    "export function retry() { return delay(); }",
  ].join("\n")]]);
  const { byFile } = resolveContextExcerpts(sources, ["retry.js"], "change retry");
  const [helper, retry] = byFile.get("retry.js")!;
  expect(helper.prerequisiteIds).toEqual([]);
  expect(retry.prerequisiteIds).toEqual([helper.id]);
});

it("links a newly retained dependency helper to its side-effect import", () => {
  const sources = new Map([
    ["retry.js", "import { delay } from './timing.js';\nexport const retry = () => delay();"],
    ["timing.js", [
      "import './setup.js';",
      "export function unused() { return 0; }",
      "export function delay() { return 1; }",
    ].join("\n")],
    ["setup.js", "export {};\nconsole.log('setup');"],
  ]);
  const { byFile, resolution } = resolveContextExcerpts(sources, ["retry.js"], "change retry");
  expect(resolution).toBe("resolved");
  const [setup] = byFile.get("setup.js")!;
  const [sideEffect, delay] = byFile.get("timing.js")!;
  expect(sideEffect.prerequisiteIds).toEqual([setup.id]);
  expect(delay.prerequisiteIds).toEqual([sideEffect.id]);
});
