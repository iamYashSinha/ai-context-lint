import { expect, it } from "vitest";
import { resolveContextExcerpts } from "../src/context-excerpts.js";

function trace(source: string, files: Record<string, string> = {}, task = "Fix Receipt.parse") {
  const result = resolveContextExcerpts(new Map(Object.entries({ "entry.ts": source, ...files })),
    ["entry.ts"], task, true);
  const excerpts = [...result.byFile.values()].flat();
  return { ...result, excerpts, text: excerpts.map(e => e.source).join("\n") };
}

it("traces a namespace call through a re-export, a constructor and an instance method", () => {
  const result = trace(`
    import * as helpers from "./api.js";
    export class Receipt {
      static parse() { return helpers.decode(); }
      print() { return helpers.print(); }
    }`, {
    "api.ts": 'export { read as decode, print } from "./reader.js";',
    "reader.ts": `export function read() { const r = new Reader(); return r.read(); }
      class Reader {
        constructor() { init(); }
        read() { return validate(); }
        print() { return "unused"; }
      }
      function init() {}
      const validate = () => true;
      export function print() {}`,
  });
  expect(result.resolution).toBe("method-focus");
  expect(result.diagnostics).toEqual([]);
  expect(result.text).toContain("const validate");
  expect(result.text).toContain("function init");
  expect(result.text).not.toContain("print");
  expect(result.excerpts.filter(e => e.owner === "Reader")).toHaveLength(2);
  const reached = new Set([result.excerpts[0].id]);
  for (const id of reached) {
    const current = result.excerpts.find(e => e.id === id)!;
    for (const next of current.prerequisiteIds) reached.add(next);
  }
  expect(reached.size).toBe(result.excerpts.length);
});

it("deduplicates shared helpers and terminates a cross-file cycle", () => {
  const result = trace(`import { check } from "./check.js";
    export class Receipt { static parse() { return check() || check(); } }`, {
    "check.ts": 'import { Receipt } from "./entry.js"; export function check() { return Receipt.parse(); }',
  });
  expect(result.excerpts).toHaveLength(2);
  expect(result.excerpts[1].prerequisiteIds).toEqual([result.excerpts[0].id]);
  expect(result.excerpts[0].prerequisiteIds).toEqual([result.excerpts[1].id]);
});

it("reports the depth boundary, dynamic calls and unknown imports without guessing by name", () => {
  const result = trace(`import { run } from "./unknown.js";
    class Receipt { parse(obj: any, key: string) { run(); obj[key](); return a(); } }
    function a() { return b(); }
    function b() { return c(); }
    function c() { return d(); }
    function d() { return e(); }
    function e() { return "too deep"; }`, {
    "other.ts": 'export function run() { return "wrong"; }',
  });
  expect(result.text).toContain("function d()");
  expect(result.text).not.toMatch(/wrong|too deep/);
  expect(result.diagnostics.map(d => d.kind)).toEqual(["unresolved-symbol", "unresolved-symbol", "depth-limit"]);
});

it("rejects ambiguous or missing targets and invalid syntax", () => {
  expect(() => trace("class Receipt { parse() {} static parse() {} }")).toThrow(/unambiguous/);
  expect(() => trace("class Other { parse() {} }")).toThrow(/unambiguous/);
  expect(() => trace("class Receipt { parse( { ")).toThrow(/syntax errors/);
});
