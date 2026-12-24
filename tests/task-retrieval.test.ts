import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { renderExcerptBundle } from "../src/context-bundle.js";
import { compileContext } from "../src/context-compiler.js";
import { buildDependencyGraph } from "../src/dependencies.js";
import { scanRepository } from "../src/scanner.js";
import { taskWords } from "../src/task-words.js";

it("normalizes accents, retains other scripts and splits ordinary camel case", () => {
  expect(taskWords("Cafe\u0301 CAFÉ 東京駅 dbIO PaymentService")).toEqual([
    "café", "café", "東京駅", "dbio", "payment", "service",
  ]);
});

async function retrieve(task: string, files: Record<string, string>) {
  const root = await mkdtemp(path.join(tmpdir(), "retrieval-"));
  try {
    for (const [file, source] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), source);
    }
    const stats = await scanRepository(root);
    const graph = await buildDependencyGraph(root, stats);
    const result = await compileContext(task, root, stats, graph);
    const { markdown } = await renderExcerptBundle(root, result);
    return { ...result, markdown };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

it.each([
  ["storage", "dbIO", "db-io"],
  ["network", "ipV4", "ip_V4"],
])("finds compact identifiers in %s and follows their imports", async (domain, name, segment) => {
  const entry = `${domain}/${segment}/index.ts`;
  const helper = "shared/validate.ts";
  const result = await retrieve(`Inspect ${domain} ${name}`, {
    [entry]: `import { validate } from "../../shared/validate.js"; export const ${name} = validate;`,
    [helper]: "export function validate() { return true; }",
    [`${domain}/${segment.replace(/[-_]/, "/")}/index.ts`]: "export const unrelated = true;",
  });
  expect(result.rootFiles).toEqual([entry]);
  expect(result.selectedFiles.sort()).toEqual([entry, helper].sort());
  expect(result.markdown).toContain("function validate()");
  expect(result.markdown).not.toContain("unrelated");
});

it("matches canonically equivalent filenames without conflating unaccented names", async () => {
  const result = await retrieve("catalog Cafe\u0301", {
    "catalog/Café.ts": "export const label = 'café';",
    "catalog/Cafe.ts": "export const label = 'cafe';",
  });
  expect(result.rootFiles?.map(file => file.normalize("NFC"))).toEqual(["catalog/Café.ts"]);
});

it("keeps repeated prose from promoting a weak directory match", async () => {
  const result = await retrieve("billing refunds failed after repeated attempts during checkout", {
    "billing/refunds.ts": "export const enabled = true;",
    "billing/notes.ts": "// failed after repeated attempts during checkout",
  });
  expect(result.rootFiles).toEqual(["billing/refunds.ts"]);
  expect(result.candidates.find(c => c.file === "billing/notes.ts")?.score).toBe(9);
});

it("ranks exact declarations above filename decoys, comments and test copies", async () => {
  const files = {
    "src/types.ts": "export class CartItem {}",
    "CartItem.ts": "// CartItem",
    "docs.ts": 'export const text = "class CartItem {}";',
    "tests/stub.ts": "export class CartItem {}",
    "other/types.ts": "export const CartItem = 2;",
  };
  const result = await retrieve("Explain CartItem", files);
  expect(result.rootFiles?.slice(0, 2)).toEqual(["other/types.ts", "src/types.ts"]);
  expect(result.candidates.filter(c => c.reasons.includes("exact declaration: CartItem"))
    .map(c => c.file)).toEqual(["other/types.ts", "src/types.ts"]);
  expect((await retrieve("Fix quantity validation in CartItem", files)).rootFiles)
    .toEqual(["other/types.ts", "src/types.ts", "CartItem.ts"]);
});

it("does not promote ordinary prose without explicit identifier quoting", async () => {
  const files = { "types.ts": "export function calculate() {}" };
  expect((await retrieve("Explain calculate", files)).rootFiles).toEqual([]);
  expect((await retrieve("Explain `calculate`", files)).rootFiles).toEqual(["types.ts"]);
});

it("includes the local declaration file behind a type-only JS specifier", async () => {
  const result = await retrieve("Explain InvoiceTotal", {
    "InvoiceTotal.ts": 'import type { Price } from "./types.js"; export type InvoiceTotal = Price;',
    "types.d.ts": "export interface Price { amount: number }",
  });
  expect(result.selectedFiles).toContain("types.d.ts");
  expect(result.markdown).toContain("interface Price");
});

it("matches the method on the named owner and ignores comments and unrelated classes", async () => {
  const result = await retrieve("Fix ledger.post", {
    "core.js": "class Ledger {\n  post() {}\n}",
    "decoy.js": "// ledger.post\nclass Blog { post() {} }",
    "wrong.js": "class Ledger { POST() {} }",
  });
  expect(result.rootFiles).toEqual(["core.js"]);
  expect(result.candidates[0].symbol).toEqual({ kind: "method", name: "Ledger.post", line: 2, points: 25 });
});

it("requires two distinct parameters and a shared filename and function term", async () => {
  const result = await retrieve("Fix invoice total and currency", {
    "invoice.js": "export function buildInvoice(total, currency) {}",
    "invoice-copy.js": "export function buildInvoice(total) { return 'currency' }",
    "invoice-other.js": "export function calculate(total, currency) {}",
    "invoice-internal.js": "function buildInvoice(total, currency) {}",
  });
  expect(result.candidates.filter(c => c.symbol).map(c => c.file)).toEqual(["invoice.js"]);
  expect(result.candidates[0].symbol?.kind).toBe("parameters");
});

it.each(["", "export "])("prefers a matching class property over a local flag (prefix %j)", async prefix => {
  const result = await retrieve("Fix filter with includeArchived", {
    "filter.js": prefix + "class Filter { accepts(options) { return options.includeArchived } }" +
      (prefix ? "" : "\nmodule.exports = Filter;"),
    "cli.js": "let includeArchived = false;",
    "noise.js": "class Filter { accepts(options) { return options.includeArchived } }",
  });
  expect(result.rootFiles).toEqual(["filter.js"]);
  expect(result.candidates[0].symbol?.kind).toBe("property");
  expect(result.candidates.find(c => c.file === "cli.js")?.symbol?.points).toBe(4);
});

it("keeps standalone mutable declarations and exported bindings discoverable", async () => {
  const result = await retrieve("Fix queueSize", {
    "state.ts": "let queueSize = 1;",
    "api.ts": "export let queueSize = 1;",
  });
  expect(result.rootFiles?.sort()).toEqual(["api.ts", "state.ts"]);
  expect(result.candidates.map(c => c.symbol?.points)).toEqual([20, 20]);
});
