import { estimateTokens } from "./tokenizer.js";
import type { ContextCompilerResult, DependencyInfo, TaskBudget } from "./types.js";

export interface BudgetUnit {
  id: string;
  hasSource: boolean;
  path: string;
  markdown: string;
  prerequisiteIds: string[];
}

// Include the counter itself. A change in digit count can change the encoded length.
function measure(body: string, limit: number, omitted: number, detail: string, partial: boolean) {
  let used = 0;
  for (let i = 0; i < 8; i++) {
    const note = partial ? "partial method trace" : omitted ? `${omitted} omitted to fit budget` : "none omitted";
    const markdown = `# Task context\n\n${used}/${limit} tokens · ${note}${detail}\n\n${body}\n`;
    const measured = estimateTokens(markdown);
    if (measured === used) return { markdown, used };
    used = measured;
  }
  throw new Error("Could not stabilize the Markdown token count");
}

// For equal scores, favor a shallow public entry over tests and internal helpers.
function tieRank(file: string) {
  const segments = file.split(/[\\/]/);
  const stem = segments.pop()!.replace(/\.[^.]+$/, "");
  const auxiliary = segments.some(part => /^(?:_|tests?$|specs?$|internal$|helpers?$)/i.test(part)) ||
    /(?:^|[._-])(?:test|spec)$/i.test(stem);
  return [Number(auxiliary), Number(stem !== "index"), segments.length];
}

function comparePaths(a: string, b: string) {
  const left = tieRank(a);
  const right = tieRank(b);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2] ||
    (a < b ? -1 : a > b ? 1 : 0);
}

export function selectBudget(
  result: ContextCompilerResult, units: BudgetUnit[], taskBlock: string, limit: number, atomic: boolean,
  formatPath: (name: string) => string, graph: DependencyInfo[], partial = false,
) {
  const byId = new Map(units.map(unit => [unit.id, unit]));
  const scores = new Map(result.candidates.map(c => [c.file, c.score]));
  const populated = new Set(units.filter(unit => unit.hasSource).map(unit => unit.path));
  const roots = [...new Set(result.rootFiles ?? result.selectedFiles)].filter(root => populated.has(root)).sort((a, b) =>
    (scores.get(b) ?? 0) - (scores.get(a) ?? 0) || comparePaths(a, b));
  if (!roots.length) {
    const suggestion = "Retry with a specific filename or identifier and check the scanned directory.";
    const budget: TaskBudget = {
      limit, usedTokens: 0, requiredTokens: 0, requiredRoot: null, status: "no-matches",
      suggestion, omittedTiedRoots: [], includedFiles: [], omitted: [], unresolvedLocal: [],
    };
    return {
      budget, selected: new Set<string>(),
      markdown: `# No matching source\n\nNo source files matched this task with non-empty content. ${suggestion}\n`,
    };
  }
  const byPath = new Map<string, string[]>();
  for (const unit of units) {
    const ids = byPath.get(unit.path) ?? [];
    ids.push(unit.id);
    byPath.set(unit.path, ids);
  }

  function extend(selected: Set<string>, root: string) {
    const ids = new Set(selected);
    const stack = [...(byPath.get(root) ?? [])];
    while (stack.length) {
      const id = stack.pop()!;
      if (ids.has(id)) continue;
      const unit = byId.get(id);
      if (!unit) throw new Error(`Missing context prerequisite: ${id}`);
      ids.add(id);
      for (const dependency of unit.prerequisiteIds) stack.push(dependency);
    }
    return ids;
  }

  const unresolved = graph.flatMap(node => (node.unresolvedLocal ?? []).map(specifier =>
    ({ path: node.file, specifier })));
  function missing(ids: Set<string>) {
    return unresolved.filter(edge => byPath.get(edge.path)?.some(id => ids.has(id)));
  }

  const tied = roots.slice(1).filter(root => scores.get(root) === scores.get(roots[0]));
  function omittedTies(ids: Set<string>) {
    return tied.filter(root => byPath.get(root)!.some(id => !ids.has(id)));
  }

  function render(ids: Set<string>, detail = "") {
    const blocks = units.filter(unit => ids.has(unit.id)).map(unit => unit.markdown);
    if (omittedTies(ids).length) detail = " · partial coverage (tied roots omitted)" + detail;
    const edges = missing(ids);
    if (edges.length) blocks.unshift("Incomplete local dependencies: " +
      edges.map(edge => formatPath(edge.path) + " → " + formatPath(edge.specifier)).join(", "));
    return measure([taskBlock, ...blocks].join("\n\n"), limit, units.length - ids.size, detail, partial);
  }

  // The highest-ranked root is mandatory. Unknown prerequisites bind the entire bundle.
  const all = new Set(byId.keys());
  let selected = atomic ? all : extend(new Set(), roots[0]);
  let output = render(selected);
  const requiredMissing = missing(selected);
  const requiredTokens = output.used;
  const exceeded = requiredTokens > limit;
  const match = result.candidates.find(candidate => candidate.file === roots[0])?.symbol;
  const suggestion = exceeded && match
    ? `Inspect ${formatPath(roots[0])} at line ${match.line} (${match.kind} match).`
    : undefined;
  if (exceeded) {
    selected = new Set();
    output = {
      used: 0,
      markdown: `# Budget exceeded\n\n0/${limit} tokens used. Required context needs ${requiredTokens} tokens. All ${units.length} units omitted.\n` +
        (suggestion ? `\n${suggestion}\n` : ""),
    };
  } else if (selected.size < all.size) {
    const full = render(all);
    if (full.used <= limit) {
      selected = all;
      output = full;
    } else {
      for (const root of roots.slice(1)) {
        const trial = extend(selected, root);
        if (trial.size === selected.size) continue;
        const next = render(trial);
        if (next.used <= limit) {
          selected = trial;
          output = next;
        }
      }
    }
  }
  // Spend spare room on omission details only after selecting context.
  const omitted = units.filter(u => !selected.has(u.id));
  if (!exceeded && omitted.length) {
    const names = [...new Set(omitted.map(u => u.path))];
    const detail = names.slice(0, 3).map(formatPath).join(", ");
    const expanded = render(selected, " — " + detail + (names.length > 3 ? " …" : ""));
    if (expanded.used <= limit) output = expanded;
  }
  const budget: TaskBudget = {
    suggestion,
    omittedTiedRoots: omittedTies(selected),
    unresolvedLocal: exceeded ? requiredMissing : missing(selected),
    limit, usedTokens: output.used, requiredTokens,
    status: exceeded ? "required-over-budget" : "fits",
    requiredRoot: roots[0] ?? null,
    includedFiles: [...new Set(units.filter(u => selected.has(u.id)).map(u => u.path))],
    omitted: omitted.map(u => ({
      id: u.id, path: u.path, reason: exceeded ? "required-over-budget" : "budget-limit",
    })),
  };
  return { markdown: output.markdown, budget, selected };
}
