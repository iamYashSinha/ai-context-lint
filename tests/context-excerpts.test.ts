import { expect, it } from "vitest";
import { extractContextExcerpts } from "../src/context-excerpts.js";

it("keeps a referenced helper and drops an unrelated private function", () => {
  const source = [
    "function required() { return 1; }",
    "function unrelated() { return 2; }",
    "export function retry() { return required(); }",
  ].join("\n");
  const excerpts = extractContextExcerpts("retry.ts", source, "change retry");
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
])("keeps the whole file when slicing is uncertain (%s)", (file, source) => {
  expect(extractContextExcerpts(file, source, "change retry")).toEqual([
    expect.objectContaining({ path: file, startLine: 1, source }),
  ]);
});
