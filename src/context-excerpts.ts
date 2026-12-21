import ts from "typescript-parser";
import type { ContextExcerpt } from "./types.js";

const supportingCode = "Kept imports and declarations as task context or supporting code.";
const supportedExtension = /\.(?:[cm]?[jt]s|[jt]sx)$/i;

function usesDynamicReferences(node: ts.Node): true | undefined {
  if (ts.isIdentifier(node) && (node.text === "eval" || node.text === "require")) return true;
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) return true;
  return ts.forEachChild(node, usesDynamicReferences);
}

function unrelatedFunctions(ast: ts.SourceFile, task: string): ts.Statement[] {
  const identifiers = new Map<string, number>();
  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node)) identifiers.set(node.text, (identifiers.get(node.text) ?? 0) + 1);
    ts.forEachChild(node, visit);
  }
  visit(ast);

  const taskWords = new Set(words(task));
  return ast.statements.filter(statement =>
    ts.isFunctionDeclaration(statement) && statement.name && statement.body &&
    !statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword ||
      modifier.kind === ts.SyntaxKind.DefaultKeyword) &&
    identifiers.get(statement.name.text) === 1 &&
    !words(statement.name.text).some(word => taskWords.has(word)),
  );
}

function renderExcerpts(ast: ts.SourceFile, removable: readonly ts.Statement[], reason: string): ContextExcerpt[] {
  const source = ast.text;
  const file = ast.fileName;
  const line = (offset: number) => ast.getLineAndCharacterOfPosition(offset).line + 1;
  function excerpt(start: number, end: number): ContextExcerpt {
    return { path: file, startLine: line(start), endLine: line(Math.max(start, end - 1)),
      reason, source: source.slice(start, end) };
  }
  if (!removable.length) return [excerpt(0, source.length)];

  const excerpts: ContextExcerpt[] = [];
  let start = 0;
  const keep = (end: number) => {
    const content = source.slice(start, end);
    if (content.trim()) {
      const first = start + content.search(/\S/);
      const firstLineStart = ast.getPositionOfLineAndCharacter(line(first) - 1, 0);
      excerpts.push(excerpt(
        Math.max(start, firstLineStart), start + content.trimEnd().length,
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

export function resolveContextExcerpts(
  sources: ReadonlyMap<string, string>, roots: readonly string[], task: string,
): Map<string, ContextExcerpt[]> {
  const virtualPath = (file: string) => file.split("\\").join("/");
  const byVirtualPath = new Map([...sources.keys()].map(file => [virtualPath(file), file]));
  const files = new Map([...byVirtualPath].map(([name, file]) => [
    name, ts.createSourceFile(name, sources.get(file)!, ts.ScriptTarget.Latest, true),
  ]));
  const originalPath = (excerpt: ContextExcerpt): ContextExcerpt => ({
    ...excerpt, path: byVirtualPath.get(excerpt.path) ?? excerpt.path,
  });
  const wholeBundle = (reason: string) => new Map([...files].map(([file, ast]) => [
    byVirtualPath.get(file)!, renderExcerpts(ast, [], reason).map(originalPath),
  ]));
  const options: ts.CompilerOptions = {
    allowJs: true, noLib: true, types: [], jsx: ts.JsxEmit.Preserve,
    moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext,
  };
  // The compiler host can only see the repository sources already checked by the bundle reader.
  const host: ts.CompilerHost = {
    getSourceFile: file => files.get(file),
    getDefaultLibFileName: () => "",
    writeFile: () => {},
    getCurrentDirectory: () => "",
    getCanonicalFileName: file => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: file => files.has(file),
    readFile: file => files.get(file)?.text,
  };
  const program = ts.createProgram([...files.keys()].filter(file => supportedExtension.test(file)), options, host);
  const checker = program.getTypeChecker();
  const rootSet = new Set(roots.map(virtualPath));
  const kept = new Set<ts.Statement>();
  const pending: ts.Statement[] = [];
  function keep(statement: ts.Statement): void {
    if (kept.has(statement)) return;
    kept.add(statement);
    pending.push(statement);
  }

  for (const [file, ast] of files) {
    if (!supportedExtension.test(file) || !ts.isExternalModule(ast) || program.getSyntacticDiagnostics(ast).length) {
      return wholeBundle(`Kept whole files because ${file} is unsupported, is a script, or has syntax errors.`);
    }
    if (usesDynamicReferences(ast)) {
      return wholeBundle(`Kept whole files because ${file} uses eval, require, or a dynamic import.`);
    }
    const isRoot = rootSet.has(file);
    const unused = isRoot ? new Set(unrelatedFunctions(ast, task)) : undefined;
    for (const statement of ast.statements) {
      if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
        const specifier = statement.moduleSpecifier;
        if (specifier && ts.isStringLiteral(specifier) && specifier.text.startsWith(".") &&
          !checker.getSymbolAtLocation(specifier)) {
          return wholeBundle(`Kept whole files because ${specifier.text} could not be resolved from ${file}.`);
        }
        const bindings = ts.isImportDeclaration(statement) && statement.importClause?.namedBindings;
        if (bindings && ts.isNamespaceImport(bindings)) {
          return wholeBundle(`Kept whole files because ${file} uses a namespace import.`);
        }
        if (ts.isExportDeclaration(statement) && (!statement.exportClause || !ts.isNamedExports(statement.exportClause))) {
          return wholeBundle(`Kept whole files because ${file} uses a wildcard or namespace re-export.`);
        }
        kept.add(statement);
        // Local export lists are public entry points. Follow the bindings they name.
        if (ts.isExportDeclaration(statement) && !specifier) pending.push(statement);
      } else if (isRoot ? !unused?.has(statement) : !canOmitWhenUnreferenced(statement)) {
        keep(statement);
      }
    }
  }

  let unresolved: string | undefined;
  function follow(node: ts.Node): void {
    if (unresolved) return;
    if (ts.isIdentifier(node)) {
      let symbol = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
        symbol = checker.getAliasedSymbol(symbol);
        if (!symbol.declarations?.length) {
          unresolved = `Kept whole files because the imported or re-exported name ${node.text} could not be resolved in ${node.getSourceFile().fileName}.`;
          return;
        }
      }
      for (const declaration of symbol?.declarations ?? []) {
        let owner: ts.Node = declaration;
        while (owner.parent && !ts.isSourceFile(owner.parent)) owner = owner.parent;
        if (owner.parent && ts.isSourceFile(owner.parent) && ts.isStatement(owner)) keep(owner);
      }
    }
    ts.forEachChild(node, follow);
  }
  for (let index = 0; index < pending.length && !unresolved; index++) follow(pending[index]);
  if (unresolved) return wholeBundle(unresolved);

  return new Map([...files].map(([file, ast]) => [
    byVirtualPath.get(file)!, renderExcerpts(ast, ast.statements.filter(statement => !kept.has(statement)),
      rootSet.has(file) ? supportingCode : "Kept referenced declarations and supporting statements.").map(originalPath),
  ]));
}

function canOmitWhenUnreferenced(statement: ts.Statement): boolean {
  return ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) ||
    (ts.isFunctionDeclaration(statement) && !!statement.name);
}
