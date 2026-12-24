import fs from "node:fs/promises";
import path from "node:path";
import { estimateTokens } from "./tokenizer.js";
import type { ExcerptResolution } from "./context-excerpts.js";
import { selectBudget } from "./task-budget.js";
import type { ContextCompilerResult, ContextExcerpt, DependencyInfo } from "./types.js";

const languageAliases: Readonly<Record<string, string>> = {
  cjs: "javascript",
  mjs: "javascript",
  cc: "cpp",
  h: "c",
  hpp: "cpp",
  kts: "kotlin",
  sh: "bash",
};

function backtickFence(content: string, length: number): string {
  for (const match of content.matchAll(/`+/g)) {
    length = Math.max(length, match[0].length + 1);
  }
  return "`".repeat(length);
}

function fencedBlock(content: string, language = ""): string {
  const fence = backtickFence(content, 3);
  const newline = content.endsWith("\n") ? "" : "\n";
  return `${fence}${language}\n${content}${newline}${fence}`;
}

function inlineCode(value: string): string {
  // Quoting preserves control characters in filenames and rationale on one line.
  const quoted = JSON.stringify(value);
  const fence = backtickFence(quoted, 1);
  return `${fence} ${quoted} ${fence}`;
}

function isWithin(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative !== "" && relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function buildContextBundle(
  root: string, result: ContextCompilerResult,
  extract?: (sources: ReadonlyMap<string, string>, roots: readonly string[], task: string) => ExcerptResolution,
  budget?: { limit: number; graph: DependencyInfo[] },
) {
  const files = [...new Set(result.context.contextFiles)].sort();
  const selected = new Set(result.selectedFiles);
  const candidates = new Map(result.candidates.map(candidate => [candidate.file, candidate]));
  const taskBlock = fencedBlock(result.task, "text");
  const sections = ["# Task context bundle", "## Task", taskBlock, "## Source files"];
  if (!files.length) sections.push("No source files matched this task.");

  const excerptSections = [...sections];
  const excerpts: ContextExcerpt[] = [];
  const sources = new Map<string, string>();
  const entries = [];
  const realRoot = await fs.realpath(root);
  async function readSource(file: string) {
    const absolute = path.resolve(root, file);
    if (path.isAbsolute(file) || !isWithin(root, absolute)) {
      throw new Error(`Source path is outside the repository: ${JSON.stringify(file)}`);
    }
    const sourcePath = await fs.realpath(absolute);
    if (!isWithin(realRoot, sourcePath)) {
      throw new Error(`Source path is outside the repository: ${JSON.stringify(file)}`);
    }

    return fs.readFile(sourcePath, "utf8");
  }
  for (const file of files) {
    const source = await readSource(file);
    sources.set(file, source);
    const extension = path.extname(file).slice(1).toLowerCase();
    const language = /^[a-z0-9]+$/.test(extension)
      ? (Object.hasOwn(languageAliases, extension) ? languageAliases[extension] : extension)
      : "";
    const candidate = candidates.get(file);
    const selection = selected.has(file)
      ? "Included in the compiler's selected files."
      : "Additional dependency included by the task compiler.";
    const rationale = candidate?.reasons.length
      ? `\n- Compiler signals (score ${candidate.score}): ${candidate.reasons.map(inlineCode).join(", ")}`
      : "";
    const heading = `### ${inlineCode(file)}`;
    const explanation = `- ${selection}${rationale}`;
    sections.push(heading, explanation, fencedBlock(source, language));
    entries.push({ file, heading, explanation, language });
  }
  const wholeMarkdown = sections.join("\n\n") + "\n";
  if (!extract) {
    if (!budget) return { markdown: wholeMarkdown };
    const imports = new Map(budget.graph.map(node => [node.file, node.imports]));
    const units = entries.map(({ file, heading, language }) => ({
      id: file, path: file, hasSource: Boolean(sources.get(file)?.trim()),
      markdown: heading + "\n" + fencedBlock(sources.get(file)!, language),
      prerequisiteIds: (imports.get(file) ?? []).filter(dep => sources.has(dep)),
    }));
    const { markdown, budget: usage } = selectBudget(result, units, taskBlock, budget.limit, false, inlineCode, budget.graph);
    return { markdown, budget: usage };
  }
  const { byFile, resolution, diagnostics, methodRoot } = extract(sources, result.rootFiles ?? result.selectedFiles, result.task);
  for (const { file, heading, explanation, language } of entries) {
    const fileExcerpts = byFile.get(file) ?? [];
    if (!fileExcerpts.length) continue;
    if (budget) {
      excerpts.push(...fileExcerpts);
      continue;
    }
    excerptSections.push(heading, explanation);
    for (const excerpt of fileExcerpts) {
      excerpts.push(excerpt);
      excerptSections.push(
        `- Lines ${excerpt.startLine}–${excerpt.endLine}. ${excerpt.reason}`,
        fencedBlock(excerpt.source, language),
      );
    }
  }
  if (budget) {
    const languages = new Map(entries.map(entry => [entry.file, entry.language]));
    const unit = (e: ContextExcerpt) => ({
      id: e.id, path: e.path, hasSource: Boolean(e.source.trim()), prerequisiteIds: e.prerequisiteIds,
      markdown: `### ${inlineCode(e.path)} L${e.startLine}-${e.endLine}${e.owner ? " · " + inlineCode(e.owner) : ""}\n` +
        fencedBlock(e.source, languages.get(e.path) ?? path.extname(e.path).slice(1)),
    });
    const units = excerpts.map(unit);
    const prompt = resolution === "method-focus"
      ? `Partial method context (up to 4 calls deep). ${diagnostics.length} call sites not followed. Imports, state and other dependencies may be missing.\n\n${taskBlock}`
      : taskBlock;
    // Helpers may also be lexical candidates. Only the requested method is a
    // starting point for this view, and its entire trace must fit together.
    const selection = methodRoot ? { ...result, rootFiles: [methodRoot] } : result;
    const render = (extra: ContextExcerpt[]) => selectBudget(selection,
      [...units, ...extra.map(unit)], extra.length ? prompt +
        "\n\nRelated test examples follow the trace. Check behavior both with and without optional inputs before widening a condition." : prompt,
      budget.limit, resolution === "whole-file-fallback" || !!methodRoot, inlineCode, budget.graph, !!methodRoot);
    let output = render([]);
    if (methodRoot && output.budget.status === "fits") {
      const { rankedExamples } = await import("./method-tests.js");
      const examples = await rankedExamples(result.task, result.candidates, sources, readSource);
      const chosen: ContextExcerpt[] = [];
      const minimum = output.budget.requiredTokens;
      for (const excerpt of examples) {
        const trial = render([...chosen, excerpt]);
        if (trial.budget.status !== "fits") continue;
        chosen.push(excerpt);
        output = trial;
        if (chosen.length === 3) break;
      }
      // Examples spend spare capacity and never raise the required minimum.
      output.budget.requiredTokens = minimum;
      excerpts.push(...chosen);
    }
    return { markdown: output.markdown, budget: output.budget, comparison: {
      diagnostics, resolution, excerpts: excerpts.filter(e => output.selected.has(e.id)),
      estimatedTokens: output.budget.usedTokens, wholeFileEstimatedTokens: estimateTokens(wholeMarkdown),
    } };
  }
  const markdown = excerptSections.join("\n\n") + "\n";
  return { markdown, comparison: {
    diagnostics, excerpts, resolution, estimatedTokens: estimateTokens(markdown),
    wholeFileEstimatedTokens: estimateTokens(wholeMarkdown),
  } };
}

export async function renderContextBundle(root: string, result: ContextCompilerResult): Promise<string> {
  return (await buildContextBundle(root, result)).markdown;
}

export async function renderExcerptBundle(root: string, result: ContextCompilerResult) {
  const { resolveContextExcerpts } = await import("./context-excerpts.js");
  return buildContextBundle(root, result, resolveContextExcerpts);
}

export async function writeContextBundle(destination: string, root: string, result: ContextCompilerResult): Promise<void> {
  const markdown = await renderContextBundle(root, result);
  await fs.writeFile(destination, markdown, { encoding: "utf8", flag: "wx" });
}

export async function renderBudgetBundle(
  root: string, result: ContextCompilerResult, graph: DependencyInfo[], limit: number, excerpts: boolean, focusMethod = false,
) {
  const extract = excerpts ? (await import("./context-excerpts.js")).resolveContextExcerpts : undefined;
  return buildContextBundle(root, result, extract && ((sources, roots, task) =>
    extract(sources, roots, task, focusMethod)), { limit, graph });
}
