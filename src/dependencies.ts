import fs from "node:fs/promises";
import path from "node:path";

import type { DependencyInfo, FileStat } from "./types.js";

import ts from "typescript-parser";

function localImports(file: string, content: string) {
  const imports = new Set<string>();
  if (!/\.[cm]?[jt]sx?$/i.test(file)) return imports;
  function visit(node: ts.Node): void {
    const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
      ? node.moduleSpecifier
      : ts.isExternalModuleReference(node) ? node.expression
      : ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
        node.expression.text === "require" ? node.arguments[0] : undefined;
    if (specifier && ts.isStringLiteralLike(specifier) && /^\.{1,2}(?:\/|$)/.test(specifier.text)) {
      imports.add(specifier.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(ts.createSourceFile(file, content, ts.ScriptTarget.Latest));
  return imports;
}

const extensions = [".ts", ".tsx", ".d.ts", ".js", ".jsx", ".mjs", ".cjs"];

export async function resolveImport(
  currentFile: string,
  importPath: string,
  root: string,
  scanned?: ReadonlyMap<string, DependencyInfo>,
): Promise<string | null> {
  if (!importPath.startsWith(".")) return null;
  const base = path.resolve(path.dirname(currentFile), importPath);
  const stem = base.replace(/\.[jt]sx?$/, "");
  const directoryOnly = /(?:^|\/)\.{1,2}$|\/$/.test(importPath);
  const candidates = [
    ...(directoryOnly ? [] : [base, ...extensions.map(ext => stem + ext)]),
    ...extensions.map(ext => path.join(base, "index" + ext)),
  ];
  for (const candidate of candidates) {
    const name = path.relative(root, candidate);
    if (scanned ? scanned.has(name) : await fs.stat(candidate).then(stat => stat.isFile(), () => false)) {
      return name;
    }
  }
  return null;
}

export async function buildDependencyGraph(
  root: string,
  files: FileStat[]
): Promise<DependencyInfo[]> {
  const graph = new Map<string, DependencyInfo>();

  for (const file of files) {
    graph.set(file.path, {
      file: file.path,
      imports: [],
      importedBy: [],
    });
  }

  for (const file of files) {
    const absolutePath = path.resolve(root, file.path);
    const content = await fs.readFile(absolutePath, "utf8");

    const node = graph.get(file.path)!;
    const imports = new Set<string>();
    for (const specifier of localImports(file.path, content)) {
      const resolved = await resolveImport(absolutePath, specifier, root, graph);
      if (resolved) imports.add(resolved);
      else (node.unresolvedLocal ??= []).push(specifier);
    }
    node.imports = [...imports];
  }

  for (const node of graph.values()) {
    for (const dependency of node.imports) {
      const dependencyNode = graph.get(dependency);

      if (dependencyNode) {
        dependencyNode.importedBy.push(node.file);
      }
    }
  }

  return [...graph.values()];
}