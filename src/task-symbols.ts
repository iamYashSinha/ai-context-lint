import ts from "typescript-parser";
import { taskWords } from "./task-words.js";

export interface SymbolMatch {
  kind: "declaration" | "method" | "parameters" | "property" | "local-variable";
  name: string;
  line: number;
  points: number;
}

export function taskSymbols(task: string) {
  const tokens = task.match(/[\p{ID_Start}$_][\p{ID_Continue}$]*/gu) ?? [];
  const names = new Set(tokens.filter(name => /[\p{Ll}\d]\p{Lu}|[_$]/u.test(name) ||
    task.includes("`" + name + "`")));
  const methods = new Map<string, Set<string>>();
  for (const [, owner, member] of task.matchAll(/([\p{ID_Start}$_][\p{ID_Continue}$]*)\.([\p{ID_Start}$_][\p{ID_Continue}$]*)/gu)) {
    if (/^[cm]?[jt]sx?$/i.test(member)) continue;
    const key = owner.toLowerCase();
    const members = methods.get(key) ?? new Set<string>();
    members.add(member);
    methods.set(key, members);
  }
  const identifiers = [...names, ...[...methods.values()].flatMap(set => [...set])];
  return { names, methods, identifiers };
}

// Recognize the direct CommonJS form without following runtime assignments.
function commonJsExports(ast: ts.SourceFile) {
  const names = new Set<string>();
  for (const statement of ast.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isBinaryExpression(statement.expression)) continue;
    const { left, right, operatorToken } = statement.expression;
    if (operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(left) &&
      ts.isIdentifier(left.expression) && left.expression.text === "module" &&
      left.name.text === "exports" && ts.isIdentifier(right)) names.add(right.text);
  }
  return names;
}

export function matchSymbol(
  file: string, source: string, symbols: ReturnType<typeof taskSymbols>, topic: string[], filenameTerms: string[],
): SymbolMatch | undefined {
  if (!/\.[cm]?[jt]sx?$/i.test(file)) return;
  const { names, methods } = symbols;
  if (!filenameTerms.length && !symbols.identifiers.some(name => source.includes(name))) return;
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const exported = commonJsExports(ast);
  let best: SymbolMatch | undefined;
  function record(kind: SymbolMatch["kind"], name: string, node: ts.Node, points: number) {
    if (best && best.points >= points) return;
    best = { kind, name, points, line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1 };
  }
  for (const statement of ast.statements) {
    const publicName = (name: string) => exported.has(name) || (ts.canHaveModifiers(statement) &&
      ts.getModifiers(statement)?.some(mod => mod.kind === ts.SyntaxKind.ExportKeyword));
    if (ts.isVariableStatement(statement)) {
      for (const { name } of statement.declarationList.declarations) {
        if (!ts.isIdentifier(name) || !names.has(name.text)) continue;
        if (statement.declarationList.flags & ts.NodeFlags.Const || publicName(name.text)) {
          record("declaration", name.text, name, 20);
        } else {
          record("local-variable", name.text, name, 4);
        }
      }
      continue;
    }
    if (!(ts.isClassDeclaration(statement) || ts.isFunctionDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement) ||
      ts.isEnumDeclaration(statement)) || !statement.name) continue;
    const name = statement.name.text;
    if (names.has(name)) record("declaration", name, statement.name, 20);
    if (ts.isClassDeclaration(statement)) {
      for (const member of statement.members) {
        if (ts.isMethodDeclaration(member) && member.body && ts.isIdentifier(member.name) &&
          methods.get(name.toLowerCase())?.has(member.name.text)) {
          record("method", name + "." + member.name.text, member.name, 25);
        }
      }
    }
    if (!filenameTerms.length || !publicName(name) || !taskWords(name).some(word => filenameTerms.includes(word))) continue;
    if (ts.isFunctionDeclaration(statement) && statement.body) {
      const params = statement.parameters.map(p => p.name).filter(ts.isIdentifier)
        .map(p => p.text).filter(p => topic.includes(p.toLowerCase()));
      if (new Set(params.map(p => p.toLowerCase())).size >= 2) record("parameters", name + "(" + params.join(", ") + ")", statement.name, 10);
    }
    if (ts.isClassDeclaration(statement) && names.size) {
      function visit(node: ts.Node): void {
        if (ts.isPropertyAccessExpression(node) && names.has(node.name.text)) {
          record("property", node.name.text, node.name, 10);
        }
        ts.forEachChild(node, visit);
      }
      visit(statement);
    }
  }
  return best;
}
