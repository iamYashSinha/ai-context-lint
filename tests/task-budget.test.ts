import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { renderBudgetBundle } from "../src/context-bundle.js";
import { compileContext } from "../src/context-compiler.js";
import { buildDependencyGraph } from "../src/dependencies.js";
import { scanRepository } from "../src/scanner.js";
import { estimateTokens } from "../src/tokenizer.js";
import type { Report } from "../src/types.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "task-budget-"));
  await cp("tests/fixtures/checkout", root, { recursive: true });
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

const task = "Change checkout total";
async function prepare(description = task) {
  const files = await scanRepository(root);
  const graph = await buildDependencyGraph(root, files);
  const result = await compileContext(description, root, files, graph);
  return (limit: number, excerpts = true) => renderBudgetBundle(root, result, graph, limit, excerpts);
}

it("counts the complete Markdown, fits exactly and refuses to cut the receipt chain", async () => {
  const render = await prepare();
  const sample = await render(300);
  const count = estimateTokens(sample.markdown);
  const exact = await render(count);
  expect(exact.budget).toMatchObject({ status: "fits", usedTokens: count, requiredTokens: count, omitted: [] });
  expect(exact.markdown).toContain(`${count}/${count} tokens`);
  expect(estimateTokens(exact.markdown)).toBe(count);
  expect(exact.markdown).toContain("giftReceipt");
  expect(exact.markdown).not.toContain("quoteShipping");
  const short = await render(count - 1);
  expect(short.budget).toMatchObject({ status: "required-over-budget", usedTokens: 0, requiredTokens: count });
  expect(short.comparison?.excerpts).toEqual([]);
  expect(short.markdown).not.toContain("function");
  expect(short.markdown).toContain("Budget exceeded");
});

it.each([true, false])("ranks tied roots by path and shares pricing once (excerpts=%s)", async excerpts => {
  await cp("tests/fixtures/budget/CheckoutTotalAudit.ts.txt", join(root, "CheckoutTotalAudit.ts"));
  const render = await prepare();
  const full = await render(999, excerpts);
  expect(full.budget?.omitted).toEqual([]);
  expect(full.markdown.match(/function discount\(/g)).toHaveLength(1);
  expect(full.markdown).toContain("function checkoutTotalAudit");
  const tight = await render(full.budget!.requiredTokens + 25, excerpts);
  expect(tight.budget?.requiredRoot).toBe("CheckoutTotal.ts");
  expect(tight.budget?.omitted).toEqual([expect.objectContaining({
    path: "CheckoutTotalAudit.ts", reason: "budget-limit",
  })]);
  expect(tight.markdown).toContain("CheckoutTotalAudit.ts");
  expect(tight.markdown).not.toContain("function checkoutTotalAudit");
  expect(tight.markdown).toContain("function discount");
  expect(tight.markdown).toContain("giftReceipt");
  expect(estimateTokens(tight.markdown)).toBe(tight.budget!.usedTokens);
  expect(tight.budget!.usedTokens).toBeLessThanOrEqual(tight.budget!.limit);
  expect(tight).toEqual(await render(tight.budget!.limit, excerpts));
  if (excerpts) {
    const kept = tight.comparison!.excerpts;
    for (const e of kept) for (const id of e.prerequisiteIds) expect(kept.some(k => k.id === id)).toBe(true);
  }
});

it("skips an oversized candidate and still considers smaller roots", async () => {
  await writeFile(join(root, "CheckoutTotalB.ts"), 'export const checkoutTotalB = "' + "large ".repeat(500) + '";');
  await writeFile(join(root, "CheckoutTotalC.ts"), "export const checkoutTotalC = 1;");
  const output = await (await prepare())(300);
  expect(output.budget?.includedFiles).toContain("CheckoutTotalC.ts");
  expect(output.budget?.includedFiles).not.toContain("CheckoutTotalB.ts");
  expect(estimateTokens(output.markdown)).toBeLessThanOrEqual(300);
});

it("keeps whole-bundle fallback atomic even when one root would fit", async () => {
  await writeFile(join(root, "CheckoutTotalExtra.ts"), 'export const checkoutTotalExtra = () => import("./pricing.js");');
  const render = await prepare();
  const full = await render(999);
  expect(full.comparison?.resolution).toBe("whole-file-fallback");
  expect((await render(full.budget!.usedTokens - 1)).budget?.status).toBe("required-over-budget");
});

it("terminates on cycles and preserves the complete dependency group", async () => {
  await writeFile(join(root, "AlphaBeta.ts"), 'import { b } from "./other.js"; export function a() { return b(); }');
  await writeFile(join(root, "other.ts"), 'import { a } from "./AlphaBeta.js"; export function b() { return a(); }');
  const render = await prepare("alpha beta");
  for (const excerpts of [true, false]) {
    expect((await render(300, excerpts)).budget?.includedFiles).toEqual(["AlphaBeta.ts", "other.ts"]);
  }
});

it("treats an unmatched task as empty context", async () => {
  const render = await prepare("quantum banana");
  const output = await render(300);
  expect(output.markdown).toContain("No source files matched");
  expect(output.budget).toMatchObject({ status: "no-matches", requiredRoot: null, includedFiles: [] });
});

function cli(...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", root, ...args], { encoding: "utf8" });
}

it("exports exact usage, reports infeasibility and keeps CI independent", async () => {
  const args = ["--task", task, "--json", "--excerpts", "--budget"];
  const path = join(root, "context.md");
  const result = cli(...args, "300", "--output", path);
  expect(result.status).toBe(0);
  const report: Report = JSON.parse(result.stdout);
  expect(report.budget?.usedTokens).toBe(estimateTokens(await readFile(path, "utf8")));
  expect(report.excerptBundle?.estimatedTokens).toBe(report.budget?.usedTokens);
  expect(cli(...args, "300", "--output", path).stderr).toMatch(/EEXIST/);
  const diagnostic = join(root, "failure.md");
  const failure = cli(...args, "0", "--output", diagnostic);
  expect(failure.status).toBe(1);
  expect(await readFile(diagnostic, "utf8")).toContain("Budget exceeded");
  const summary = cli("--task", task, "--excerpts", "--budget", "300");
  expect(summary.stdout).toContain(`${report.budget!.usedTokens}/300`);
  expect(summary.stdout).toContain("CheckoutTotal.ts");
  expect(summary.stdout).not.toContain("Unique context:");
  expect(JSON.parse(failure.stdout).budget.status).toBe("required-over-budget");
  expect(cli(...args, "300", "--ci", "--max-tokens", "1").stderr).toContain("CI check failed");
  expect(JSON.parse(cli("--task", task, "--json").stdout)).not.toHaveProperty("budget");
}, 20000);

it("rejects invalid limits and requires a task", () => {
  expect(cli("--budget", "50").stderr).toContain("--budget requires --task");
  for (const bad of ["-1", "2.5", "NaN", "9007199254740992"]) {
    expect(cli("--task", task, "--budget", bad).stderr).toContain("non-negative safe integer");
  }
}, 15000);


it("preserves exact Markdown accounting across token digit boundaries", async () => {
  const render = await prepare();
  for (const limit of [999, 1000, 1000000]) {
    const { markdown, budget } = await render(limit);
    expect(estimateTokens(markdown)).toBe(budget!.usedTokens);
    expect(markdown).toContain(`${budget!.usedTokens}/${limit} tokens`);
  }
});

it("follows multiline type imports, barrels and directory cycles without matching prose", async () => {
  await writeFile(join(root, "AlphaBeta.ts"), `import type {
    Item
  } from ".";
  // import "./fake";
  export const message = 'require("./fake")';
  export const entry: Item = 1;`);
  await writeFile(join(root, "index.ts"), 'export type {\n Item\n } from "./defs.js";');
  await writeFile(join(root, "defs.ts"), 'import "./AlphaBeta"; export type Item = number;');
  await writeFile(join(root, "fake.ts"), "export const decoy = true;");
  for (const mode of [[], ["--excerpts"]]) {
    const result = cli("--task", "alpha beta", "--budget", "500", "--json", ...mode);
    const report: Report = JSON.parse(result.stdout);
    expect(report.dependencyGraph.find(n => n.file === "AlphaBeta.ts")?.imports).toEqual(["index.ts"]);
    expect(report.budget?.includedFiles).toEqual(["AlphaBeta.ts", "defs.ts", "index.ts"]);
    expect(report.budget?.unresolvedLocal).toEqual([]);
  }
}, 15000);

it("reports missing local dependencies even on refusal", async () => {
  await writeFile(join(root, "AlphaBeta.ts"), 'import "./missing"; import "external"; export const x = 1;');
  const render = await prepare("alpha beta");
  for (const limit of [0, 500]) {
    const result = await render(limit, false);
    expect(result.budget?.unresolvedLocal).toEqual([{ path: "AlphaBeta.ts", specifier: "./missing" }]);
    if (limit) expect(result.markdown).toContain("Incomplete local dependencies");
  }
});

it.each([true, false])("distinguishes missing, empty and over-budget source (excerpts=%s)", async excerpts => {
  const mode = excerpts ? ["--excerpts"] : [];
  await writeFile(join(root, "AlphaBeta.ts"), "  \n");
  for (const description of ["quantum banana", "alpha beta"]) {
    const path = join(root, description + ".md");
    const response = cli("--task", description, "--budget", "0", "--json", "--output", path, ...mode);
    expect(response.status).toBe(2);
    expect(JSON.parse(response.stdout).budget).toMatchObject({
      status: "no-matches", usedTokens: 0, requiredRoot: null, includedFiles: [], suggestion: expect.stringContaining("Retry"),
    });
    expect(await readFile(path, "utf8")).toContain("Retry");
  }
  expect(cli("--task", "alpha beta", "--budget", "500", ...mode).stdout).toContain("No matching source");
  expect(cli("--task", "quantum banana", ...mode).status).toBe(0);
  expect(cli("--task", task, "--budget", "0", ...mode).status).toBe(1);
}, 20000);

it("prefers a public entry to tied tests and helpers and names omitted roots", async () => {
  const { mkdir } = await import("node:fs/promises");
  const paths = ["_lib/alphaBeta/index.ts", "alphaBeta/test.ts", "alphaBeta/index.ts"];
  for (const file of paths) {
    await mkdir(join(root, file, ".."), { recursive: true });
    await writeFile(join(root, file), 'export const alphaBeta = "' + "text ".repeat(50) + '";');
  }
  const render = await prepare("alpha beta");
  const tight = await render(150);
  expect(tight.budget?.requiredRoot).toBe("alphaBeta/index.ts");
  expect(tight.budget?.omittedTiedRoots.sort()).toEqual(paths.slice(0, 2).sort());
  expect(tight.markdown).toContain("partial coverage");
  expect(estimateTokens(tight.markdown)).toBeLessThanOrEqual(150);
  expect((await render(999)).budget?.omittedTiedRoots).toEqual([]);
  expect((await render(10)).budget?.status).toBe("required-over-budget");
});

it.each([["node:assert", "builtin"], ["example-package", "package"]])(
  "bounds static %s imports and keeps diagnostics on refusal", async (specifier, kind) => {
    await writeFile(join(root, "CheckoutTotal.test.ts"),
      `import check from "${specifier}"; export const checkoutTotal = check("${"large ".repeat(500)}");`);
    const render = await prepare();
    const tight = await render(300);
    expect(tight.budget?.includedFiles).toContain("CheckoutTotal.ts");
    expect(tight.budget?.includedFiles).not.toContain("CheckoutTotal.test.ts");
    const refused = await render(0);
    expect(refused.comparison?.excerpts).toEqual([]);
    expect(refused.comparison?.diagnostics).toContainEqual(expect.objectContaining({
      path: "CheckoutTotal.test.ts", kind, specifier,
    }));
    expect((await render(2000)).markdown).toContain(`import check from "${specifier}"`);
  },
);

it("retains the cause of an atomic fallback on refusal", async () => {
  await writeFile(join(root, "AlphaBeta.ts"), 'export const load = () => import("./pricing.js");');
  const result = await (await prepare("alpha beta"))(0);
  expect(result.comparison?.diagnostics).toContainEqual(expect.objectContaining({
    path: "AlphaBeta.ts", kind: "dynamic", reason: expect.stringContaining("dynamic import"),
  }));
  expect(result.comparison?.excerpts).toEqual([]);
});

it("points to a method on refusal without leaking source or cutting a dependency cycle", async () => {
  await writeFile(join(root, "core.js"), "const dep = require('./dep');\nclass Ledger {\n  post() { return dep.secret }\n}\nmodule.exports = Ledger;");
  await writeFile(join(root, "dep.js"), "require('./core'); module.exports = { secret: 42 };");
  const render = await prepare("Fix ledger.post");
  const full = await render(1000);
  expect(full.budget.includedFiles).toContain("dep.js");
  expect(full.budget.suggestion).toBeUndefined();
  const short = await render(1);
  expect(short.budget).toMatchObject({ status: "required-over-budget", usedTokens: 0, includedFiles: [] });
  expect(short.budget.suggestion).toMatch(/core.js.*line 3 \(method match\)/);
  expect(short.markdown).toContain(short.budget.suggestion);
  expect(short.markdown).not.toContain("secret");
});

it("exports a clearly marked method trace as one unit and refuses one token below its size", async () => {
  await writeFile(join(root, "receipt.js"), `import * as helpers from "./helpers.js";
    export class Receipt { static parse() { return helpers.read(); } print() { return helpers.print(); } }`);
  await writeFile(join(root, "helpers.js"), `export function read() { return 1; }
    export function print() { return "unrelated"; }`);
  const args = ["--task", "Fix Receipt.parse", "--excerpts", "--json", "--budget"];
  const before = JSON.parse(cli(...args, "999").stdout);
  expect(before.excerptBundle.resolution).toBe("whole-file-fallback");
  expect(cli("--focus-method").stderr).toContain("requires --excerpts and --budget");
  const path = join(root, "focused.md");
  const report: Report = JSON.parse(cli("--focus-method", ...args, "999", "--output", path).stdout);
  const markdown = await readFile(path, "utf8");
  expect(markdown).toContain("Partial method context");
  expect(markdown).toContain("function read");
  expect(markdown).not.toContain("unrelated");
  expect(report.excerptBundle?.resolution).toBe("method-focus");
  expect(report.budget!.usedTokens).toBe(estimateTokens(markdown));
  const size = report.budget!.usedTokens;
  const exact = cli("--focus-method", ...args, String(size));
  expect(JSON.parse(exact.stdout).budget.status).toBe("fits");
  const short = cli("--focus-method", ...args, String(size - 1));
  expect(short.status).toBe(1);
  expect(JSON.parse(short.stdout).excerptBundle.excerpts).toEqual([]);
}, 20000);

it("adds bounded test examples only after the complete method trace fits", async () => {
  await writeFile(join(root, "receipt.ts"), "export class Receipt { static parse(value: string) { return value; } }");
  await writeFile(join(root, "receipt.test.ts"), Array.from({ length: 5 }, (_, i) =>
    `it("accepts currency ${i}", () => expect(Receipt.parse("USD")).toBe("USD"));`).join("\n"));
  const files = await scanRepository(root);
  const graph = await buildDependencyGraph(root, files);
  const result = await compileContext("Fix Receipt.parse currency", root, files, graph);
  const render = (limit: number) => renderBudgetBundle(root, result, graph, limit, true, true);
  const full = await render(999);
  expect(full.budget.includedFiles).toContain("receipt.test.ts");
  expect(full.comparison?.excerpts.filter(e => e.path === "receipt.test.ts")).toHaveLength(3);
  expect(full.markdown).toContain("accepts currency 2");
  expect(full.markdown).not.toContain("accepts currency 3");
  expect(estimateTokens(full.markdown)).toBe(full.budget.usedTokens);
  const minimum = full.budget.requiredTokens;
  expect(minimum).toBeLessThan(full.budget.usedTokens);
  const tight = await render(minimum);
  expect(tight.budget.status).toBe("fits");
  expect(tight.budget.includedFiles).toEqual(["receipt.ts"]);
  expect(tight.markdown).not.toContain("Related test examples");
  expect(tight.markdown).toContain("static parse");
  const short = await render(minimum - 1);
  expect(short.budget.status).toBe("required-over-budget");
  expect(short.comparison?.excerpts).toEqual([]);
});
