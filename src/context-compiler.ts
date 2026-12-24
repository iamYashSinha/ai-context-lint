import ts from "typescript-parser";
import fs from "node:fs/promises";
import path from "node:path";
import { taskWords } from "./task-words.js";
import { analyzeCombinedContext } from "./context.js";
import { resolveImport } from "./dependencies.js";
import type { DependencyInfo, FileStat, ContextCompilerResult, ContextCandidate } from "./types.js";

const STOP = new Set(["the","and","for","with","from","into","this","that","add","fix","update","implement","support","using","make","code","file","files","our","your","new"]);
function words(value: string): string[] {
  return [...new Set(taskWords(value).filter(word => word.length >= 3 && !STOP.has(word)))];
}
function matches(value: string, term: string): boolean {
  return words(value).includes(term);
}
const INTERFACE_TERMS = ["interface", "api", "contract", "type"];
const CHANGE_ACTION = /\b(change|modify|rename|update|refactor|alter|extend|remove)\b/i;
const INTENT_PATTERNS = {
  testing: /\b(tests?|testing|specs?|specifications?)\b/i,
  "bug fix": /\b(fix|debug|bugs?|regressions?)\b/i,
  refactor: /\b(refactor|refactoring|restructure)\b/i,
  explanation: /\b(explain|describe|understand)\b/i,
};
const ROOT_SCORE = 10;
const SOURCE_POINT_LIMIT = 4;
const GENERATED_PENALTY = 5;
const TEST_ACTION = /^(write|add|create|related|unit|integration|coverage)$/;
const TEST_DIRECTORY = /^(?:__tests__|tests?|specs?)$/i;
const TEST_FILENAME = /(?:[._-](?:test|spec)$|^(?:test|spec)[_-])/i;
const GENERIC_DIRECTORY = /^(?:src|source|lib|packages?|apps?|fixtures?|__fixtures__|(?:test|fixture)[_-](?:repo|project|workspace)s?)$/i;

function pathSignals(file: FileStat) {
  const segments = file.path.split(/[\\/]/);
  const stem = path.basename(segments.pop()!, file.extension);
  return {
    stem,
    directories: segments.filter(segment => !GENERIC_DIRECTORY.test(segment) && !TEST_DIRECTORY.test(segment)),
    isTest: TEST_FILENAME.test(stem) || segments.some(segment => TEST_DIRECTORY.test(segment)),
  };
}

// A path segment such as db-IO can name the same identifier as dbIO.
// Only join short components, never arbitrary words or directory boundaries.
function matchesSegment(segment: string, term: string): boolean {
  if (matches(segment, term)) return true;
  const parts = segment.normalize("NFC").split(/[-_]/);
  return parts.length > 1 && parts.every(part => /^[\p{L}\p{N}]{1,2}$/u.test(part)) &&
    parts.join("").toLowerCase() === term;
}

function pathMatch({ stem, directories }: ReturnType<typeof pathSignals>, term: string) {
  if (matchesSegment(stem, term)) return "filename";
  if (directories.some(directory => matchesSegment(directory, term))) return "directory";
  return undefined;
}

const NAMED_IMPORT = /(?:^|[;\n])\s*import\s+(?:type\s+)?(?:[$\w]+\s*,\s*)?\{([^{}]*)\}\s*from\s*["']([^"'\n]+)["']/g;

async function relevantCallerImports(
  caller: string,
  root: string,
  dependencies: string[],
  selected: Set<string>,
  topic: string[],
): Promise<string[]> {
  const kept = new Set(dependencies.filter(dependency => selected.has(dependency)));
  if (!topic.length || kept.size === dependencies.length) return [...kept];

  const absolutePath = path.resolve(root, caller);
  const source = await fs.readFile(absolutePath, "utf8");
  const body = source.replace(NAMED_IMPORT, "");
  const identifiers = new Set(body.match(/[$A-Z_a-z][$\w]*/g));
  for (const [, bindings, specifier] of source.matchAll(NAMED_IMPORT)) {
    const relevant = bindings.split(",").some(binding => {
      const match = binding.trim().match(/^(?:type\s+)?([$\w]+)(?:\s+as\s+([$\w]+))?$/);
      if (!match) return false;
      const [, imported, alias] = match;
      return identifiers.has(alias ?? imported) && topic.some(term => matches(imported, term));
    });
    if (!relevant) continue;
    const resolved = await resolveImport(absolutePath, specifier, root);
    if (resolved && dependencies.includes(resolved)) kept.add(resolved);
  }
  return [...kept];
}

// Only promote code-shaped names or explicitly quoted identifiers. Ordinary
// prose still needs the existing path and intent evidence.
function namedSymbols(task: string) {
  const names = task.match(/[\p{ID_Start}$_][\p{ID_Continue}$]*/gu) ?? [];
  return new Set(names.filter(name => /[\p{Ll}\d]\p{Lu}|[_$]/u.test(name) ||
    task.includes("`" + name + "`")));
}

function declaredSymbol(file: string, source: string, names: Set<string>) {
  if (!/\.[cm]?[jt]sx?$/i.test(file) || ![...names].some(name => source.includes(name))) return;
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  for (const statement of ast.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const { name } of statement.declarationList.declarations) {
        if (ts.isIdentifier(name) && names.has(name.text)) return name.text;
      }
    } else if (ts.isClassDeclaration(statement) || ts.isFunctionDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement) ||
      ts.isEnumDeclaration(statement)) {
      if (statement.name && names.has(statement.name.text)) return statement.name.text;
    }
  }
}

export async function compileContext(task: string, root: string, files: FileStat[], graph: DependencyInfo[]): Promise<ContextCompilerResult> {
  const names = namedSymbols(task);
  const terms = words(task);
  if (!terms.length) throw new Error("--task requires meaningful keywords");
  const isInterfaceChange = terms.some(term => INTERFACE_TERMS.includes(term)) && CHANGE_ACTION.test(task);
  const intent = isInterfaceChange ? undefined
    : (Object.keys(INTENT_PATTERNS) as Array<keyof typeof INTENT_PATTERNS>)
      .find(kind => INTENT_PATTERNS[kind].test(task));
  const topic = intent ? terms.filter(term => !INTENT_PATTERNS[intent].test(term)
    && !(intent === "testing" && TEST_ACTION.test(term))) : terms;
  const imports = new Map(graph.map(node => [node.file, node.imports]));
  const scored = [];
  for (const file of files) {
    const source = await fs.readFile(path.resolve(root, file.path), "utf8");
    const signals = pathSignals(file);
    const { isTest } = signals;
    const candidate: ContextCandidate = { file: file.path, score: 0, reasons: [] };
    const { reasons } = candidate;
    const sourceTerms = new Set(taskWords(source));
    let sourcePoints = 0;
    let pathMatches = 0;
    for (const term of topic) {
      const location = pathMatch(signals, term);
      if (location) {
        pathMatches++;
        candidate.score += 5;
        reasons.push(`${location}: ${term}`);
      }
      // Prose alone should not turn one broad directory hit into a root.
      if (sourceTerms.has(term) && sourcePoints < SOURCE_POINT_LIMIT) {
        sourcePoints++;
        candidate.score++;
        reasons.push(`source: ${term}`);
      }
    }
    const declaration = !isTest && declaredSymbol(file.path, source, names);
    if (declaration) {
      candidate.score += 2 * ROOT_SCORE;
      reasons.push(`exact declaration: ${declaration}`);
    }
    const matchesTopic = topic.length > 0 && pathMatches === topic.length;
    if (intent && !isTest && matchesTopic) {
      candidate.score += 5;
      reasons.push(`intent: ${intent} (implementation path matches topic)`);
    }
    scored.push({ candidate, isTest, matchesTopic, isGenerated: file.isGenerated });
  }

  const implementationRoots = new Set(scored
    .filter(({ candidate, isTest, isGenerated }) =>
      !isTest && candidate.score >= ROOT_SCORE + (isGenerated ? GENERATED_PENALTY : 0))
    .map(({ candidate }) => candidate.file));
  const candidates: ContextCandidate[] = [];
  const rootSet = new Set<string>();
  for (const { candidate, isTest, matchesTopic, isGenerated } of scored) {
    let relatedTest = false;
    if (intent === "testing" && isTest) {
      const relatedImport = (imports.get(candidate.file) ?? []).find(file => implementationRoots.has(file));
      relatedTest = matchesTopic || relatedImport !== undefined;
      if (relatedTest) {
        candidate.score += 10;
        candidate.reasons.push(relatedImport ? `intent: testing (imports ${relatedImport})`
          : "intent: testing (test path matches topic)");
      }
    }
    if (isGenerated) {
      candidate.score = Math.max(0, candidate.score - GENERATED_PENALTY);
      candidate.reasons.push("generated-file penalty");
    }
    if (candidate.score > 0) candidates.push(candidate);
    // Weak source-only matches do not pull in arbitrary callers.
    if (candidate.score >= ROOT_SCORE && (!intent || !isTest || relatedTest)) rootSet.add(candidate.file);
  }
  candidates.sort((a,b) => b.score - a.score || a.file.localeCompare(b.file));
  const roots = candidates.filter(candidate => rootSet.has(candidate.file)).map(candidate => candidate.file);
  const selected = new Set<string>(roots);
  const stack = [...roots];
  while (stack.length) {
    const current = stack.pop()!;
    for (const dependency of imports.get(current) ?? []) {
      if (!selected.has(dependency)) { selected.add(dependency); stack.push(dependency); }
    }
  }
  // A caller already reached from a root keeps its full import closure.
  const callerOnly = new Set<string>();
  const candidateByFile = new Map(candidates.map(candidate => [candidate.file, candidate]));
  if (isInterfaceChange) {
    const importedBy = new Map(graph.map(node => [node.file, node.importedBy]));
    for (const rootFile of roots) {
      for (const caller of importedBy.get(rootFile) ?? []) {
        const candidate = candidateByFile.get(caller);
        if (!candidate || selected.has(caller)) continue;
        selected.add(caller);
        callerOnly.add(caller);
        candidate.reasons.push(`direct caller of: ${rootFile} (interface change)`);
      }
    }
  }
  const selectedFiles = files.map(file => file.path).filter(file => selected.has(file));
  let contextGraph = graph;
  if (callerOnly.size) {
    const topic = terms.filter(term => !INTERFACE_TERMS.includes(term) && !CHANGE_ACTION.test(term));
    // Prefer qualifiers that identify the change within the matched modules.
    const rootPaths = files.filter(file => rootSet.has(file.path)).map(pathSignals);
    const qualifiers = topic.filter(term => !rootPaths.some(signals => pathMatch(signals, term)));
    const callerImports = new Map<string, string[]>();
    for (const caller of callerOnly) {
      const dependencies = imports.get(caller) ?? [];
      const kept = await relevantCallerImports(caller, root, dependencies, selected, qualifiers.length ? qualifiers : topic);
      const included = kept.filter(file => !selected.has(file));
      const reasons = candidateByFile.get(caller)!.reasons;
      for (const file of included) reasons.push(`task-relevant import: ${file}`);
      if (kept.length < dependencies.length) reasons.push("other caller-only imports omitted");
      callerImports.set(caller, kept);
    }
    // Keep evidence-backed additions as leaves. Root paths retain their original closure.
    contextGraph = graph.map(node => selected.has(node.file)
      ? { ...node, imports: callerImports.get(node.file) ?? node.imports }
      : { ...node, imports: [] });
  }
  return {
    task, candidates, selectedFiles, rootFiles: [...roots, ...callerOnly],
    context: analyzeCombinedContext(selectedFiles, files, contextGraph),
  };
}
