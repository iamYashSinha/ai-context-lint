#!/usr/bin/env node
import path from "node:path";
import process from "node:process";
import fs from "node:fs";
import { writeFile } from "node:fs/promises";
import { Command } from "commander";
import { scanRepository } from "./scanner.js";
import { analyzeFiles, analyzeContextHotspots } from "./analyzer.js";
import { printReport } from "./reporter.js";
import type { Report } from "./types.js";
import { buildDependencyGraph } from "./dependencies.js";
import { analyzeContext, analyzeCombinedContext } from "./context.js";
import { renderBudgetBundle, renderExcerptBundle, writeContextBundle } from "./context-bundle.js";
import { compileContext } from "./context-compiler.js";

const packageJson = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const program = new Command();
program
  .name("ai-context-lint")
  .description("Analyze repository context cost and noise for AI coding agents.")
  .version(packageJson.version)
  .argument("[path]", "repository path", ".")
  .option("--json", "output JSON")
  .option("--ci", "fail if configured thresholds are exceeded")
  .option("--max-tokens <number>", "maximum allowed token count")
  .option("--files <files...>", "analyze context for specific files")
  .option("--task <description>", "compile experimental task-specific context")
  .option("--budget <tokens>", "select task context within a Markdown token limit")
  .option("--excerpts", "include experimental declaration-level context for --task")
  .option("--focus-method", "trace one Class.method up to four local calls deep with --excerpts --budget")
  .option("--output <path>", "write a Markdown context bundle for --task")
  .action(async (inputPath: string, options) => {
    if (options.focusMethod && (!options.excerpts || options.budget === undefined)) {
      throw new Error("--focus-method requires --excerpts and --budget");
    }
    if (options.budget !== undefined) {
      if (!options.task) throw new Error("--budget requires --task");
      if (!/^\d+$/.test(options.budget) || !Number.isSafeInteger(Number(options.budget))) {
        throw new Error("--budget must be a non-negative safe integer");
      }
    }
    if (options.excerpts && !options.task) throw new Error("--excerpts requires --task");
    if (options.task && options.files) throw new Error("--task and --files cannot be combined");
    if (options.output !== undefined) {
      if (!options.task) throw new Error("--output requires --task");
      if (!options.output.trim() || options.output === "-") {
        throw new Error("--output requires a file path");
      }
    }
    const root = path.resolve(inputPath);
    const allFiles = await scanRepository(root);
    const dependencyGraph = await buildDependencyGraph(root, allFiles);
    const allContextAnalysis = analyzeContext(allFiles, dependencyGraph);
    const contextCompiler = options.task
      ? await compileContext(options.task, root, allFiles, dependencyGraph)
      : undefined;
    const selected = contextCompiler?.selectedFiles ?? options.files;
    const files = selected ? allFiles.filter(file => selected.includes(file.path)) : allFiles;
    const contextAnalysis = selected
      ? allContextAnalysis.filter(context => selected.includes(context.file))
      : allContextAnalysis;
    const combinedContext = contextCompiler?.context ??
      (options.files ? analyzeCombinedContext(options.files, allFiles, dependencyGraph) : undefined);
    const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
    const totalEstimatedTokens = files.reduce((sum, file) => sum + file.estimatedTokens, 0);
    const issues = [...analyzeFiles(files), ...analyzeContextHotspots(contextAnalysis)];
    const report: Report = {
      root, files, totalBytes, totalEstimatedTokens, issues,
      contextAnalysis, dependencyGraph, combinedContext, contextCompiler,
      scopes: contextCompiler && {
        files: "task-selection",
        combinedContext: "task-context",
        issues: "task-selection-with-repository-dependencies",
        contextAnalysis: "task-selection-with-repository-dependencies",
        dependencyGraph: "repository",
      },
    };
    const maxTokens = options.maxTokens === undefined ? undefined : Number(options.maxTokens);
    if (options.ci && maxTokens !== undefined) {
      if (!Number.isFinite(maxTokens) || maxTokens < 0) {
        console.error("--max-tokens must be a non-negative number");
        process.exit(1);
      }
      const budgetTokens = combinedContext?.totalTokens ?? report.totalEstimatedTokens;
      if (budgetTokens > maxTokens) {
        console.error(`CI check failed: ${budgetTokens} tokens exceeds the maximum of ${maxTokens} tokens.`);
        process.exit(1);
      }
    }
    const bundle = contextCompiler && options.budget !== undefined
      ? await renderBudgetBundle(root, contextCompiler, dependencyGraph, Number(options.budget), options.excerpts, options.focusMethod)
      : options.excerpts && contextCompiler
        ? await renderExcerptBundle(root, contextCompiler)
        : undefined;
    report.excerptBundle = bundle?.comparison;
    report.budget = bundle?.budget;
    if (report.budget?.status === "required-over-budget") process.exitCode = 1;
    if (report.budget?.status === "no-matches") process.exitCode = 2;
    if (options.output !== undefined && contextCompiler) {
      try {
        const destination = path.resolve(options.output);
        if (bundle) {
          await writeFile(destination, bundle.markdown, { encoding: "utf8", flag: "wx" });
        } else {
          await writeContextBundle(destination, root, contextCompiler);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Could not export Markdown bundle to ${JSON.stringify(options.output)}: ${message}`);
      }
    }
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    printReport(report);
    if (!report.budget && report.excerptBundle) {
      const { estimatedTokens, wholeFileEstimatedTokens } = report.excerptBundle;
      console.log(`Markdown bundle: ${estimatedTokens} estimated tokens (whole files: ${wholeFileEstimatedTokens}).`);
    }
  });
program.parseAsync().catch(error => { console.error(error); process.exit(1); });
