import ts from "typescript-parser";
import { taskSymbols } from "./task-symbols.js";
import type { ContextExcerpt, ResolutionDiagnostic } from "./types.js";
import type { ExcerptResolution } from "./context-excerpts.js";

const maxDepth = 4;
type Unit = ts.MethodDeclaration | ts.FunctionDeclaration | ts.ConstructorDeclaration | ts.VariableStatement;

function implementation(declaration: ts.Declaration): Unit | undefined {
  if (ts.isMethodDeclaration(declaration) || ts.isConstructorDeclaration(declaration) ||
      ts.isFunctionDeclaration(declaration)) return declaration.body ? declaration : undefined;
  if (ts.isClassDeclaration(declaration)) return declaration.members.find(
    (member): member is ts.ConstructorDeclaration => ts.isConstructorDeclaration(member) && !!member.body);
  if (ts.isVariableDeclaration(declaration) && declaration.initializer &&
      (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer)) &&
      ts.isVariableStatement(declaration.parent.parent)) return declaration.parent.parent;
}

// A bounded reading aid. Resolve actual symbols in the same in-memory project as
// normal excerpts, without treating every sibling member as part of the call.
export function traceMethod(
  files: Map<string, ts.SourceFile>, paths: Map<string, string>, roots: Set<string>,
  task: string, checker: ts.TypeChecker,
): ExcerptResolution {
  const { methods } = taskSymbols(task);
  const matches: ts.MethodDeclaration[] = [];
  for (const file of roots) {
    const ast = files.get(file);
    if (!ast) continue;
    for (const statement of ast.statements) {
      if (!ts.isClassDeclaration(statement) || !statement.name) continue;
      const names = methods.get(statement.name.text.toLowerCase());
      for (const member of statement.members) {
        if (ts.isMethodDeclaration(member) && member.body && ts.isIdentifier(member.name) &&
            names?.has(member.name.text)) matches.push(member);
      }
    }
  }
  if (matches.length !== 1 || methods.size !== 1 || [...methods.values()][0].size !== 1) {
    throw new Error("--focus-method needs one unambiguous Class.method implementation in the selected files.");
  }

  const byFile = new Map<string, ContextExcerpt[]>();
  const diagnostics: ResolutionDiagnostic[] = [];
  const seen = new Map<Unit, ContextExcerpt>();
  const queue: { unit: Unit; depth: number }[] = [];
  function enqueue(unit: Unit, depth: number) {
    const existing = seen.get(unit);
    if (existing) return existing;
    const ast = unit.getSourceFile();
    const path = paths.get(ast.fileName)!;
    const start = unit.getStart(ast);
    const line = (pos: number) => ast.getLineAndCharacterOfPosition(pos).line + 1;
    const owner = ts.isClassLike(unit.parent)
      ? unit.parent.name?.getText(ast) : undefined;
    const excerpt: ContextExcerpt = {
      owner,
      path, id: `${path}:${start}-${unit.end}`, prerequisiteIds: [],
      startLine: line(start), endLine: line(unit.end - 1), source: ast.text.slice(start, unit.end),
      reason: depth ? `Local call at depth ${depth}` : "Requested method",
    };
    const list = byFile.get(path) ?? [];
    list.push(excerpt);
    byFile.set(path, list);
    seen.set(unit, excerpt);
    queue.push({ unit, depth });
    return excerpt;
  }
  const methodRoot = enqueue(matches[0], 0).path;
  for (const { unit, depth } of queue) {
    const from = seen.get(unit)!;
    const ids = new Set<string>();
    function visit(node: ts.Node): void {
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const expr = node.expression;
        let symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(expr) ? expr.name : expr);
        if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
        const targets = (symbol?.declarations ?? []).map(implementation).filter(t => t !== undefined);
        const target = targets.length === 1 ? targets[0] : undefined;
        // Nested helpers are already present verbatim in the enclosing excerpt.
        if (target && target.getSourceFile() === unit.getSourceFile() &&
            target.pos >= unit.pos && target.end <= unit.end) {
          ts.forEachChild(node, visit);
          return;
        }
        if (target && (seen.has(target) || depth < maxDepth)) {
          const dependency = enqueue(target, depth + 1);
          if (dependency !== from) ids.add(dependency.id);
        } else {
          const ast = unit.getSourceFile();
          const { line, character } = ast.getLineAndCharacterOfPosition(expr.getStart(ast));
          diagnostics.push({ path: from.path, kind: target ? "depth-limit" : "unresolved-symbol",
            reason: `Line ${line + 1}, column ${character + 1}: ${target ? "call depth limit" : "no unique local implementation"}.` });
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(unit);
    from.prerequisiteIds = [...ids];
  }
  return { byFile, diagnostics, methodRoot, resolution: "method-focus" };
}
