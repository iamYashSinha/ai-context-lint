import { traceMethod } from "./method-context.js";
import { isBuiltin } from "node:module";
import { taskWords as words } from "./task-words.js";
import ts from "typescript-parser";
import type { ContextExcerpt, ExcerptStatus, ResolutionDiagnostic } from "./types.js";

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

interface ExcerptSpan {
  start: number;
  end: number;
  excerpt: ContextExcerpt;
}

function renderExcerpts(
  ast: ts.SourceFile, file: string, removable: readonly ts.Statement[], reason: string,
): ExcerptSpan[] {
  const source = ast.text;
  const line = (offset: number) => ast.getLineAndCharacterOfPosition(offset).line + 1;
  function excerpt(start: number, end: number): ExcerptSpan {
    return {
      start, end,
      excerpt: {
        id: `${file}:${start}-${end}`, prerequisiteIds: [], path: file,
        startLine: line(start), endLine: line(Math.max(start, end - 1)),
        reason, source: source.slice(start, end),
      },
    };
  }
  if (!removable.length) return [excerpt(0, source.length)];

  const excerpts: ExcerptSpan[] = [];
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

export interface ExcerptResolution {
  resolution: ExcerptStatus;
  methodRoot?: string;
  diagnostics: ResolutionDiagnostic[];
  byFile: Map<string, ContextExcerpt[]>;
}

export function resolveContextExcerpts(
  sources: ReadonlyMap<string, string>, roots: readonly string[], task: string, focusMethod = false,
): ExcerptResolution {
  const virtualPath = (file: string) => file.split("\\").join("/");
  const byVirtualPath = new Map([...sources.keys()].map(file => [virtualPath(file), file]));
  const files = new Map([...byVirtualPath].map(([name, file]) => [
    name, ts.createSourceFile(name, sources.get(file)!, ts.ScriptTarget.Latest, true),
  ]));
  const diagnostics: ResolutionDiagnostic[] = [];
  const external = new Set<ts.Statement>();
  const wholeBundle = (path: string, kind: ResolutionDiagnostic["kind"], reason: string, specifier?: string): ExcerptResolution => ({
    diagnostics: [...diagnostics, { path: byVirtualPath.get(path) ?? path, kind, reason, specifier }],
    resolution: "whole-file-fallback",
    byFile: new Map([...files].map(([name, ast]) => {
      const file = byVirtualPath.get(name)!;
      return [file, renderExcerpts(ast, file, [], reason).map(span => span.excerpt)];
    })),
  });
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
  if (focusMethod) {
    if (program.getSyntacticDiagnostics().length) throw new Error("--focus-method cannot trace syntax errors. Use ordinary excerpts.");
    return traceMethod(files, byVirtualPath, new Set([...rootSet].filter(file => supportedExtension.test(file))), task, checker);
  }
  // Follow imports out of opaque modules, never backwards into their callers.
  const whole = new Map<ts.SourceFile, string>();
  const links = new Map<ts.Statement, ts.SourceFile>();
  const kept = new Set<ts.Statement>();
  const pending: ts.Statement[] = [];
  const prerequisites = new Map<ts.Statement, Set<ts.Statement>>();
  function requireStatement(from: ts.Statement, to: ts.Statement): void {
    if (from === to) return;
    const required = prerequisites.get(from) ?? new Set<ts.Statement>();
    required.add(to);
    prerequisites.set(from, required);
    keep(to);
  }
  function keep(statement: ts.Statement): void {
    if (kept.has(statement)) return;
    kept.add(statement);
    pending.push(statement);
  }

  for (const [file, ast] of files) {
    if (!supportedExtension.test(file) || !ts.isExternalModule(ast) || program.getSyntacticDiagnostics(ast).length) {
      return wholeBundle(file, "unsupported", `Kept whole files because ${file} is unsupported, is a script, or has syntax errors.`);
    }
    if (usesDynamicReferences(ast)) {
      return wholeBundle(file, "dynamic", `Kept whole files because ${file} uses eval, require, or a dynamic import.`);
    }
    const isRoot = rootSet.has(file);
    const unused = isRoot ? new Set(unrelatedFunctions(ast, task)) : undefined;
    for (const statement of ast.statements) {
      if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
        const specifier = statement.moduleSpecifier;
        const target = specifier && checker.getSymbolAtLocation(specifier)?.declarations?.find(ts.isSourceFile);
        if (target) links.set(statement, target);
        if (specifier && ts.isStringLiteral(specifier) && specifier.text.startsWith(".") && !target) {
          return wholeBundle(file, "missing-local", `Kept whole files because ${specifier.text} could not be resolved from ${file}.`, specifier.text);
        }
        // A static package binding ends at the import. Keep the statement, but
        // never read third-party source or treat a missing relative file this way.
        if (!target && specifier && ts.isStringLiteral(specifier) &&
          (isBuiltin(specifier.text) || /^(?:@[\w.-]+\/)?[a-zA-Z0-9][\w.-]*(?:\/.*)?$/.test(specifier.text))) {
          external.add(statement);
          diagnostics.push({
            path: byVirtualPath.get(file)!, kind: isBuiltin(specifier.text) ? "builtin" : "package",
            specifier: specifier.text, reason: "External module source is outside the local graph.",
          });
        }
        const bindings = ts.isImportDeclaration(statement) && statement.importClause?.namedBindings;
        const namespaceImport = bindings && ts.isNamespaceImport(bindings);
        const wildcard = ts.isExportDeclaration(statement) &&
          (!statement.exportClause || !ts.isNamedExports(statement.exportClause));
        if (namespaceImport || wildcard) {
          const kind = namespaceImport ? "a namespace import" : "a wildcard or namespace re-export";
          if (!target) return wholeBundle(file, "opaque", `Kept whole files because ${file} uses ${kind} with no local target.`);
          const reason = `Kept whole file because it uses ${kind}.`;
          diagnostics.push({ path: byVirtualPath.get(file)!, kind: "opaque", reason });
          whole.set(ast, reason);
        }
        kept.add(statement);
        // The emitted statement still names its bindings even if the only
        // consumer was trimmed. Link those names to their declarations too.
        if (!namespaceImport && !wildcard) pending.push(statement);
      } else if (isRoot ? !unused?.has(statement) : !canOmitWhenUnreferenced(statement)) {
        keep(statement);
      }
    }
  }

  // A whole file can use any of its dependencies, including type-only imports.
  // Map iteration visits new entries once, even with shared or cyclic imports.
  for (const ast of whole.keys()) {
    for (const statement of ast.statements) {
      keep(statement);
      const target = links.get(statement);
      if (target && !whole.has(target)) {
        whole.set(target, `Kept whole file as a dependency of ${ast.fileName}.`);
      }
    }
  }
  if (whole.size && whole.size === files.size) {
    return wholeBundle(whole.keys().next().value!.fileName, "opaque", "Kept whole files because wildcard or namespace references cover the entire selection.");
  }

  let unresolved: ResolutionDiagnostic | undefined;
  function follow(node: ts.Node, from: ts.Statement): void {
    if (unresolved) return;
    if (ts.isIdentifier(node)) {
      let symbol = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      const aliases = new Set<ts.Symbol>();
      let consumers = [from];
      while (symbol && !aliases.has(symbol)) {
        const owners = (symbol.declarations ?? []).flatMap(declaration => {
          let owner: ts.Node = declaration;
          while (owner.parent && !ts.isSourceFile(owner.parent)) owner = owner.parent;
          return owner.parent && ts.isSourceFile(owner.parent) && ts.isStatement(owner) ? [owner] : [];
        });
        for (const consumer of consumers) {
          for (const owner of owners) requireStatement(consumer, owner);
        }
        if (!(symbol.flags & ts.SymbolFlags.Alias)) break;

        if (owners.length && owners.every(owner => external.has(owner))) break;
        aliases.add(symbol);
        // Follow one hop at a time so import and re-export statements remain prerequisites.
        symbol = checker.getImmediateAliasedSymbol(symbol);
        if (!symbol?.declarations?.length || aliases.has(symbol)) {
          const path = node.getSourceFile().fileName;
          unresolved = { path, kind: "unresolved-symbol",
            reason: `Kept whole files because the imported or re-exported name ${node.text} could not be resolved in ${path}.` };
          return;
        }
        if (owners.length) consumers = owners;
      }
    }
    ts.forEachChild(node, child => follow(child, from));
  }
  for (let index = 0; index < pending.length && !unresolved; index++) follow(pending[index], pending[index]);
  if (unresolved) return wholeBundle(unresolved.path, unresolved.kind, unresolved.reason);

  // Import and re-export statements can execute supporting code in another module.
  for (const ast of files.values()) {
    for (const statement of ast.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      if (ts.isImportDeclaration(statement) ? statement.importClause?.isTypeOnly : statement.isTypeOnly) continue;
      if (!statement.moduleSpecifier) continue;
      const bareImport = ts.isImportDeclaration(statement) && !statement.importClause;
      const imported = checker.getSymbolAtLocation(statement.moduleSpecifier)?.valueDeclaration;
      if (!imported || !ts.isSourceFile(imported)) {
        if (bareImport) {
          return wholeBundle(ast.fileName, "opaque", `Kept whole files because a side-effect import could not be resolved from ${ast.fileName}.`);
        }
        continue;
      }
      if (bareImport) {
        for (const sibling of ast.statements) {
          if (kept.has(sibling)) requireStatement(sibling, statement);
        }
      }
      for (const target of imported.statements) {
        if (kept.has(target) && !canOmitWhenUnreferenced(target)) requireStatement(statement, target);
      }
    }
  }

  const byFile = new Map<string, ContextExcerpt[]>();
  const excerptByStatement = new Map<ts.Statement, ContextExcerpt>();
  for (const [name, ast] of files) {
    const file = byVirtualPath.get(name)!;
    const spans = renderExcerpts(ast, file, ast.statements.filter(statement => !kept.has(statement)),
      whole.get(ast) ?? (rootSet.has(name) ? supportingCode : "Kept referenced declarations and supporting statements."));
    if (whole.has(ast)) spans[0].excerpt.wholeFileFallback = true;
    byFile.set(file, spans.map(span => span.excerpt));
    let index = 0;
    for (const statement of ast.statements) {
      if (!kept.has(statement)) continue;
      const start = statement.getStart(ast);
      while (spans[index] && start >= spans[index].end) index++;
      const span = spans[index];
      if (span && start >= span.start) excerptByStatement.set(statement, span.excerpt);
    }
  }

  const idsByExcerpt = new Map<ContextExcerpt, Set<string>>();
  for (const [statement, dependencies] of prerequisites) {
    const excerpt = excerptByStatement.get(statement);
    if (!excerpt) continue;
    const ids = idsByExcerpt.get(excerpt) ?? new Set<string>();
    for (const dependency of dependencies) {
      const required = excerptByStatement.get(dependency);
      if (required && required !== excerpt) ids.add(required.id);
    }
    idsByExcerpt.set(excerpt, ids);
  }
  // A wildcard has no named declaration to link. Connect the retained import
  // directly to the single intact excerpt, including type-only and cyclic edges.
  for (const [statement, target] of links) {
    if (!whole.has(target)) continue;
    const excerpt = excerptByStatement.get(statement);
    const dependency = byFile.get(byVirtualPath.get(target.fileName)!)?.[0];
    if (!excerpt || !dependency || dependency === excerpt) continue;
    const ids = idsByExcerpt.get(excerpt) ?? new Set<string>();
    ids.add(dependency.id);
    idsByExcerpt.set(excerpt, ids);
  }
  for (const [excerpt, ids] of idsByExcerpt) excerpt.prerequisiteIds = [...ids].sort();

  return { diagnostics, resolution: whole.size ? "selective-fallback" : "resolved", byFile };
}

function canOmitWhenUnreferenced(statement: ts.Statement): boolean {
  return ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) ||
    (ts.isFunctionDeclaration(statement) && !!statement.name);
}
