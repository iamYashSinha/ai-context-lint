import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import type { Report } from "../src/types.js";
import { estimateTokens } from "../src/tokenizer.js";

it("reports the same task context in text and JSON and labels repository import costs separately", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "context-report-"));
  try {
    await Promise.all([
      writeFile(path.join(root, "PaymentClient.ts"), "export interface PaymentClient {}"),
      writeFile(path.join(root, "Controller.ts"),
        "import type { PaymentClient } from './PaymentClient.js';\n" +
        "import { Logger } from './Logger.js';\nexport const handle = (client: PaymentClient) => Logger;"),
      writeFile(path.join(root, "Logger.ts"),
        "import './Controller.js';\nexport const Logger = {};"),
    ]);
    const run = (...args: string[]) => execFileSync(
      process.execPath, ["--import", "tsx", "src/cli.ts", root, ...args], { encoding: "utf8" },
    );
    const taskArgs = ["--task", "Change the payment client interface"];
    const report: Report = JSON.parse(run(...taskArgs, "--json"));
    const output = run(...taskArgs);
    const [taskContext, repositoryDiagnostics] = output.split(
      "Repository dependency diagnostics for task-selected files",
    );
    const context = report.combinedContext!;
    expect(report.scopes).toMatchObject({
      combinedContext: "task-context",
      contextAnalysis: "task-selection-with-repository-dependencies",
      dependencyGraph: "repository",
    });
    expect(context).toEqual(report.contextCompiler?.context);
    expect(context.contextFiles).toEqual(expect.arrayContaining(["PaymentClient.ts", "Controller.ts"]));
    expect(context.contextFiles).not.toContain("Logger.ts");
    expect(taskContext).toContain("Task-specific context");
    expect(taskContext).toContain(`Unique context:    ${context.totalTokens.toLocaleString()}`);
    expect(taskContext).toContain(`Context files:     ${context.contextFiles.length}`);
    expect(taskContext).not.toContain("Logger.ts");
    expect(repositoryDiagnostics).toContain("Logger.ts");
    expect(report.contextAnalysis.find(entry => entry.file === "Controller.ts")?.transitiveFiles)
      .toContain("Logger.ts");
    expect(report.dependencyGraph.map(entry => entry.file)).toContain("Logger.ts");
    expect(JSON.parse(run("--json"))).not.toHaveProperty("scopes");
    expect(JSON.parse(run("--files", "Controller.ts", "--json")).combinedContext.contextFiles)
      .toContain("Logger.ts");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 15_000);

it("exports exactly the task context including shared caller dependencies and preserves stdout", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "context-export-"));
  try {
    const sources = {
      "PaymentClient.ts": "export interface PaymentClient {}",
      "Adapter.ts": "import type { PaymentClient } from './PaymentClient.js';\n" +
        "import type { PaymentResult } from './shared.js';\n" +
        "export const adapt = (client: PaymentClient): PaymentResult => ({});",
      "Controller.ts": "import type { PaymentClient } from './PaymentClient.js';\n" +
        "import type { PaymentResult } from './shared.js';\nimport './logger.js';\n" +
        "export const handle = (client: PaymentClient): PaymentResult => ({});",
      "shared.ts": "export interface PaymentResult {}",
      "logger.ts": "export const Logger = {};",
    };
    await Promise.all(Object.entries(sources).map(([file, source]) => writeFile(path.join(root, file), source)));
    const taskArgs = ["--task", "Change the payment client result interface"];
    const run = (...args: string[]) => spawnSync(
      process.execPath, ["--import", "tsx", "src/cli.ts", root, ...args], { encoding: "utf8" },
    );
    const destination = path.join(root, "context bundle.md");
    const baseline = run(...taskArgs, "--json");
    const exported = run(...taskArgs, "--json", "--output", destination);
    expect(exported.status, exported.stderr).toBe(0);
    expect(exported.stdout).toBe(baseline.stdout);

    const report: Report = JSON.parse(exported.stdout);
    const bundle = await readFile(destination, "utf8");
    const headings = [...bundle.matchAll(/^### ` (.+) `$/gm)].map(match => JSON.parse(match[1]));
    expect(headings).toEqual([...report.combinedContext!.contextFiles].sort());
    expect(report.contextCompiler!.selectedFiles).not.toContain("shared.ts");
    expect(headings).toContain("shared.ts");
    expect(headings).not.toContain("logger.ts");
    expect(bundle).toContain("task-relevant import: shared.ts");
    for (const file of headings as Array<keyof typeof sources>) {
      expect(bundle.split(sources[file])).toHaveLength(2);
    }

    const textDestination = path.join(root, "text report bundle.md");
    const text = run(...taskArgs, "--output", textDestination);
    expect(text.status, text.stderr).toBe(0);
    expect(text.stdout).toBe(run(...taskArgs).stdout);
    expect(await readFile(textDestination, "utf8")).toBe(bundle);

    const missingParent = path.join(root, "missing", "context.md");
    for (const [args, message] of [
      [["--output", destination], /--output requires --task/],
      [[...taskArgs, "--files", "shared.ts", "--output", destination], /--task and --files/],
      [[...taskArgs, "--output=-"], /--output requires a file path/],
      [[...taskArgs, "--output", destination], /Could not export Markdown bundle.*EEXIST/],
      [[...taskArgs, "--output", missingParent], /Could not export Markdown bundle.*ENOENT/],
      [[...taskArgs, "--ci", "--max-tokens", "0", "--output", path.join(root, "blocked.md")], /CI check failed/],
    ] as const) {
      const failed = run(...args);
      expect(failed.status).toBe(1);
      expect(failed.stdout).toBe("");
      expect(failed.stderr).toMatch(message);
    }
    expect(await readFile(destination, "utf8")).toBe(bundle);
    await expect(readFile(path.join(root, "blocked.md"))).rejects.toThrow(/ENOENT/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 20_000);

it("exports deterministic payment retry excerpts and counts both rendered bundles", async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "retry-excerpts-"));
  try {
    const task = ["test-repo", "--task", "Change retry behavior in PaymentService", "--json"];
    const run = (...args: string[]) => execFileSync(
      process.execPath, ["--import", "tsx", "src/cli.ts", ...task, ...args],
      { encoding: "utf8" },
    );
    const wholePath = path.join(temp, "whole.md");
    const excerptPath = path.join(temp, "excerpts.md");
    const wholeReport: Report = JSON.parse(run("--output", wholePath));
    expect(wholeReport).not.toHaveProperty("excerptBundle");
    const report: Report = JSON.parse(run("--excerpts", "--output", excerptPath));
    expect(JSON.parse(run("--excerpts"))).toEqual(report);
    const [whole, excerpts] = await Promise.all([readFile(wholePath, "utf8"), readFile(excerptPath, "utf8")]);
    expect(whole).toContain("function formatReceipt");
    expect(excerpts).not.toContain("function formatReceipt");
    expect(excerpts).toContain("this.retry.execute");
    expect(excerpts).toContain("export class RetryPolicy");
    expect(excerpts).toContain("export class PaymentClient");
    expect(excerpts).toContain("export class HttpClient");
    expect(excerpts).toContain("interface BackoffOptions");
    expect(excerpts).toContain("function computeDelay");
    expect(excerpts).toContain("computeDelay as calculateDelay");
    expect(whole).toContain("function describeSchedule");
    expect(excerpts).not.toContain("function describeSchedule");
    const comparison = report.excerptBundle!;
    expect(comparison.excerpts).toEqual(expect.arrayContaining([expect.objectContaining({
      path: "src/payment/RetryPolicy.ts",
      startLine: 1,
      endLine: 15,
      source: expect.stringContaining("return operation()"),
    })]));
    for (const excerpt of comparison.excerpts) {
      expect(excerpts).toContain(`Lines ${excerpt.startLine}–${excerpt.endLine}. ${excerpt.reason}`);
      expect(excerpts).toContain(excerpt.source);
    }
    expect(comparison.estimatedTokens).toBe(estimateTokens(excerpts));
    expect(comparison.wholeFileEstimatedTokens).toBe(estimateTokens(whole));
    expect(comparison.estimatedTokens).toBeLessThan(comparison.wholeFileEstimatedTokens);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}, 15000);

it("exports matching JavaScript retry excerpts in JSON and repeatable Markdown", async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "js-retry-excerpts-"));
  try {
    const run = (output: string): Report => JSON.parse(execFileSync(process.execPath, [
      "--import", "tsx", "src/cli.ts", "tests/fixtures/javascript-retry",
      "--task", "Change JavaScriptRetryPolicy retry behavior", "--excerpts", "--json", "--output", output,
    ], { encoding: "utf8" }));
    const firstPath = path.join(temp, "first.md");
    const secondPath = path.join(temp, "second.md");
    const first = run(firstPath).excerptBundle!;
    const second = run(secondPath).excerptBundle!;
    const [markdown, repeated] = await Promise.all([readFile(firstPath, "utf8"), readFile(secondPath, "utf8")]);
    expect(repeated).toBe(markdown);
    expect(second).toEqual(first);
    expect(first.resolution).toBe("resolved");

    const rendered = [...markdown.matchAll(
      /^### ` "([^"]+)" `\n[\s\S]*?^- Lines (\d+)–(\d+)\. (.*)\n\n```js\n([\s\S]*?)\n```/gm,
    )].map(([, path, startLine, endLine, reason, source]) => ({
      path, startLine: Number(startLine), endLine: Number(endLine), reason, source,
    }));
    expect(rendered).toEqual(first.excerpts.map(({ path, startLine, endLine, reason, source }) => ({
      path, startLine, endLine, reason, source: source.replace(/\n$/, ""),
    })));
    const [policy, barrel, timing] = first.excerpts;
    expect(policy.path).toBe("JavaScriptRetryPolicy.js");
    expect(barrel.path).toBe("backoff.js");
    expect(timing.path).toBe("timing.js");
    expect(timing.source).toContain("function computeDelay");
    expect(markdown).not.toContain("function describeSchedule");
    expect(policy.prerequisiteIds).toEqual([barrel.id]);
    expect(barrel.prerequisiteIds).toEqual([timing.id]);
    expect(timing.prerequisiteIds).toEqual([]);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}, 15000);

it("keeps receipt exports intact while trimming pricing in both checkout exports", async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "checkout-"));
  try {
    const run = (...args: string[]): Report => JSON.parse(execFileSync(process.execPath, [
      "--import", "tsx", "src/cli.ts", "tests/fixtures/checkout", "--task", "Change checkout total",
      "--json", ...args,
    ], { encoding: "utf8" }));
    const before = path.join(temp, "whole.md");
    const after = path.join(temp, "excerpts.md");
    expect(run("--output", before).excerptBundle).toBeUndefined();
    const bundle = run("--excerpts", "--output", after).excerptBundle!;
    expect(run("--excerpts").excerptBundle).toEqual(bundle);
    const whole = await readFile(before, "utf8");
    const markdown = await readFile(after, "utf8");
    expect(bundle.resolution).toBe("selective-fallback");
    expect(bundle.wholeFileEstimatedTokens).toBe(estimateTokens(whole));
    expect(bundle.estimatedTokens).toBe(estimateTokens(markdown));
    expect(bundle.estimatedTokens).toBeLessThan(bundle.wholeFileEstimatedTokens);
    expect(bundle.excerpts.filter(e => e.wholeFileFallback).map(e => e.path))
      .toEqual(["receipts.ts", "templates.ts"]);
    for (const excerpt of bundle.excerpts) {
      expect(markdown).toContain(excerpt.source);
      expect(markdown).toContain(excerpt.reason);
    }
    const [checkout, pricing, receipts, templates] = bundle.excerpts;
    expect(checkout.prerequisiteIds).toEqual(expect.arrayContaining([pricing.id, receipts.id]));
    expect(receipts.prerequisiteIds).toEqual([templates.id]);
    expect(whole).toContain("quoteShipping");
    expect(markdown).not.toMatch(/quoteShipping|formatPriceHistory/);
    expect(markdown).toContain("function discount");
    expect(markdown).toContain("function giftReceipt");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}, 20_000);
