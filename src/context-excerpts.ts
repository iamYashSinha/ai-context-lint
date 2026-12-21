import ts from "typescript-parser";
import type { ContextExcerpt } from "./types.js";

export function extractContextExcerpts(file: string, source: string, task: string): ContextExcerpt[] {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false);
  const line = (offset: number) => ast.getLineAndCharacterOfPosition(offset).line + 1;
  function excerpt(start: number, end: number, reason: string): ContextExcerpt {
    return { path: file, startLine: line(start), endLine: line(Math.max(start, end - 1)),
      reason, source: source.slice(start, end) };
  }
  const whole = (reason: string) => [excerpt(0, source.length, reason)];
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(file)) return whole("Source syntax is outside the supported formats.");
  if (!ts.isExternalModule(ast) || ts.transpileModule(source, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve },
  }).diagnostics?.some(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error)) {
    return whole("Kept the whole file because it is a script or has syntax errors.");
  }

  const identifiers = new Map<string, number>();
  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node)) identifiers.set(node.text, (identifiers.get(node.text) ?? 0) + 1);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  if (identifiers.has("eval")) return whole("Kept the whole file because eval can reference local declarations.");

  const taskWords = new Set(words(task));
  const removable = ast.statements.filter(statement =>
    ts.isFunctionDeclaration(statement) && statement.name && statement.body &&
    !statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword ||
      modifier.kind === ts.SyntaxKind.DefaultKeyword) &&
    identifiers.get(statement.name.text) === 1 &&
    !words(statement.name.text).some(word => taskWords.has(word)),
  );
  if (!removable.length) return whole("Kept imports and declarations as task context or supporting code.");

  const excerpts: ContextExcerpt[] = [];
  let start = 0;
  const keep = (end: number) => {
    const content = source.slice(start, end);
    if (content.trim()) {
      const first = start + content.search(/\S/);
      const firstLineStart = ast.getPositionOfLineAndCharacter(line(first) - 1, 0);
      excerpts.push(excerpt(
        Math.max(start, firstLineStart), start + content.trimEnd().length,
        "Kept imports and declarations as task context or supporting code.",
      ));
    }
  };
  for (const statement of removable) {
    keep(statement.getFullStart());
    start = statement.end;
  }
  keep(source.length);
  return excerpts;
}

function words(text: string): string[] {
  return text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]+/g) ?? [];
}
