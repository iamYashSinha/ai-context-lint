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

it.each([
  'export * from "./store.js";',
  'export * as store from "./store.js";',
  'import * as store from "./store.js"; export const get = () => store.read();',
])("bounds fallback to the local dependency tree for %s", statement => {
  const sources = new Map([
    ["api.ts", statement],
    ["store.ts", 'import type { Key } from "./types.js"; export function read(key?: Key) {}\nexport function extra() {}'],
    ["types.ts", 'export type Key = string; export type Other = number;'],
    ["search.ts", 'export function search() {}\nfunction unrelated() {}'],
  ]);
  const { resolution, byFile } = resolveContextExcerpts(sources, ["api.ts", "search.ts"], "search");
  expect(resolution).toBe("selective-fallback");
  const [api] = byFile.get("api.ts")!;
  const [store] = byFile.get("store.ts")!;
  const [types] = byFile.get("types.ts")!;
  for (const excerpt of [api, store, types]) {
    expect(excerpt.source).toBe(sources.get(excerpt.path));
    expect(excerpt.reason).toContain("Kept whole file");
  }
  expect(api.prerequisiteIds).toEqual([store.id]);
  expect(store.prerequisiteIds).toEqual([types.id]);
  expect(byFile.get("search.ts")![0].source).not.toContain("unrelated");
});

it("preserves shared dependencies once, including cycles and type-only wildcard edges", () => {
  const sources = new Map([
    ["api.ts", 'export type * from "./types.js";'],
    ["types.ts", 'import type { Row } from "./other.js"; export type Id = string; export type Rows = Row[];'],
    ["other.ts", 'import type { Id } from "./types.js"; export type Row = { id: Id };'],
    ["client.ts", 'import type { Id } from "./types.js"; export type Result = Id;\nfunction unused() {}'],
  ]);
  const { resolution, byFile } = resolveContextExcerpts(sources, ["api.ts", "client.ts"], "query");
  expect(resolution).toBe("selective-fallback");
  const [api, types, other, client] = [...byFile.values()].flat();
  expect(byFile.size).toBe(4);
  expect(byFile.get("types.ts")).toHaveLength(1);
  expect(types.source).toBe(sources.get("types.ts"));
  expect(api.prerequisiteIds).toEqual([types.id]);
  expect(types.prerequisiteIds).toEqual([other.id]);
  expect(other.prerequisiteIds).toEqual([types.id]);
  expect(client.prerequisiteIds).toEqual([types.id]);
  expect(client.source).not.toContain("unused");
});

it.each([
  'export * from "./missing.js";',
  'export * from "unknown-package";',
  'export const load = () => import("./store.js");',
  'export const load = require("./store.js");',
  'export function broken( {',
])("keeps the full bundle when the boundary is unknown for %s", source => {
  const sources = new Map([
    ["index.ts", 'export * from "./store.js";'],
    ["store.ts", source],
    ["safe.ts", "export function safe() {}\nfunction unused() {}"],
  ]);
  const result = resolveContextExcerpts(sources, ["index.ts", "safe.ts"], "safe");
  expect(result.resolution).toBe("whole-file-fallback");
  for (const [file, text] of sources) {
    expect(result.byFile.get(file)).toEqual([expect.objectContaining({ source: text, prerequisiteIds: [] })]);
  }
});

it("reports whole-file fallback when every selected module needs to stay intact", () => {
  const sources = new Map([
    ["index.ts", 'export * from "./store.js";'],
    ["store.ts", "export function first() {}\nexport function second() {}"],
  ]);
  const result = resolveContextExcerpts(sources, ["index.ts"], "first");
  expect(result.resolution).toBe("whole-file-fallback");
  expect(result.byFile.get("store.ts")![0].source).toBe(sources.get("store.ts"));
});

it("keeps a retained import linked after pruning its only caller", () => {
  const sources = new Map([
    ["entry.ts", 'import { read } from "./lib.js"; export const result = read();'],
    ["lib.ts", 'import { pad } from "./pad.js";\nexport function read() { return 1; }\nexport function unused() { return pad(); }'],
    ["pad.ts", "export function pad() { return 0; }\nexport function other() {}"],
  ]);
  const { byFile, resolution } = resolveContextExcerpts(sources, ["entry.ts"], "read");
  expect(resolution).toBe("resolved");
  const [lib] = byFile.get("lib.ts")!;
  const [pad] = byFile.get("pad.ts")!;
  expect(lib.source).not.toContain("unused");
  expect(pad.source).not.toContain("other");
  expect(lib.prerequisiteIds).toContain(pad.id);
});
