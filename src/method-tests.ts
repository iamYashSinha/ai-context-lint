import ts from "typescript-parser";
import { taskWords } from "./task-words.js";
import { taskSymbols } from "./task-symbols.js";
import { isTestPath } from "./context-compiler.js";
import type { ContextCandidate, ContextExcerpt } from "./types.js";

// Examples are lexical evidence from the repository's tests. A matching receiver
// spelling is not proof that the test exercises the same runtime implementation.
export function methodExamples(task: string, file: string, source: string) {
  const entry = [...taskSymbols(task).methods][0];
  if (!entry) return [];
  const [owner, members] = entry;
  const [method] = members;
  if (!source.includes(method)) return [];
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const topic = task.replace(/[\p{ID_Start}$_][\p{ID_Continue}$]*\.[\p{ID_Start}$_][\p{ID_Continue}$]*/gu, " ");
  const general = new Set(["fix", "change", "update", "test", "the", "and", "for", "with", "from", "when"]);
  const terms = [...new Set(taskWords(topic).filter(t => t.length >= 2 && !general.has(t)))];
  const examples: { score: number; excerpt: ContextExcerpt }[] = [];
  function callsMethod(n: ts.Node): boolean {
    return (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === method && ts.isIdentifier(n.expression.expression) &&
      n.expression.expression.text.toLowerCase() === owner) || !!ts.forEachChild(n, callsMethod);
  }
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
        ["it", "test"].includes(node.expression.text) && node.arguments.length >= 2 &&
        ts.isStringLiteralLike(node.arguments[0]) && ts.isExpressionStatement(node.parent)) {
      const statement = node.parent;
      const start = statement.getStart(ast);
      if (statement.end - start > 1800) return;
      if (!callsMethod(node.arguments[1])) return;
      const text = source.slice(start, statement.end);
      const title = new Set(taskWords(node.arguments[0].text));
      const body = new Set(taskWords(text));
      const matches = (set: Set<string>, t: string) => set.has(t) || set.has(t + "s");
      let score = 0;
      for (const term of terms) {
        if (matches(title, term)) score += 4;
        else if (matches(body, term)) score += /^\d+$/.test(term) ? 5 : 1;
      }
      if (score) examples.push({ score, excerpt: {
        id: `${file}:${start}-${statement.end}`, path: file, source: text, prerequisiteIds: [],
        startLine: ast.getLineAndCharacterOfPosition(start).line + 1,
        endLine: ast.getLineAndCharacterOfPosition(statement.end - 1).line + 1,
        reason: "Related test example",
      } });
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return examples;
}

// Bound optional file reads and full Markdown recounts on large projects.
export async function rankedExamples(
  task: string, candidates: ContextCandidate[], selected: ReadonlyMap<string, string>,
  readSource: (file: string) => Promise<string>,
) {
  const examples = [];
  const tests = candidates.filter(c => isTestPath(c.file) &&
    /\.[cm]?[jt]sx?$/i.test(c.file) && !selected.has(c.file));
  for (const { file } of tests.slice(0, 32)) {
    examples.push(...methodExamples(task, file, await readSource(file)));
  }
  examples.sort((a, b) => b.score - a.score || a.excerpt.path.localeCompare(b.excerpt.path) ||
    a.excerpt.startLine - b.excerpt.startLine);
  return examples.slice(0, 6).map(example => example.excerpt);
}
