import { expect, it } from "vitest";
import { resolveContextExcerpts } from "../src/context-excerpts.js";

it("keeps a referenced helper and drops an unrelated private function", () => {
  const source = [
    "function required() { return 1; }",
    "function unrelated() { return 2; }",
    "export function retry() { return required(); }",
  ].join("\n");
  const excerpts = resolveContextExcerpts(new Map([["retry.ts", source]]), ["retry.ts"], "change retry").get("retry.ts")!;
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
  expect(resolveContextExcerpts(new Map([[file, source]]), [file], "change retry").get(file)).toEqual([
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
  const excerpts = resolveContextExcerpts(files, ["policy.ts"], "change retry");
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
  const excerpts = resolveContextExcerpts(files, ["policy.ts"], "change retry");
  for (const [file, source] of files) {
    expect(excerpts.get(file)).toEqual([expect.objectContaining({ source, reason: expect.stringContaining(reason) })]);
  }
});

it("deduplicates helpers shared through a cycle", () => {
  const files = new Map([
    ["policy.ts", "import { delay } from './timing.js';\nexport const retry = () => [delay(1), delay(2)];"],
    ["timing.ts", "import { limit } from './limit.js';\nexport function delay(n: number): number { return n ? limit(n - 1) : 0; }"],
    ["limit.ts", "import { delay } from './timing.js';\nexport function limit(n: number): number { return delay(n); }"],
  ]);
  const excerpts = resolveContextExcerpts(files, ["policy.ts"], "change retry");
  expect(excerpts.get("limit.ts")?.map(excerpt => excerpt.source)).toEqual([files.get("limit.ts")]);
  expect(excerpts.get("timing.ts")?.map(excerpt => excerpt.source)).toEqual([files.get("timing.ts")]);
});

it("follows a type-only reference to a declaration file", () => {
  const files = new Map([
    ["policy.ts", "import type { Options } from './types.js';\nexport function retry(opts: Options) { return opts.ms; }"],
    ["types.d.ts", "export interface Options { ms: number; }\nexport interface Unused { label: string; }"],
  ]);
  const excerpts = resolveContextExcerpts(files, ["policy.ts"], "change retry");
  expect(excerpts.get("types.d.ts")).toEqual([expect.objectContaining({
    startLine: 1,
    endLine: 1,
    source: "export interface Options { ms: number; }",
  })]);
});
