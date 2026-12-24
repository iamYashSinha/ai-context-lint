import type { SymbolMatch } from "./task-symbols.js";

export type IssueSeverity = "info" | "warning" | "error";

export interface FileStat {
  path: string;
  extension: string;
  bytes: number;
  estimatedTokens: number;
  isGenerated: boolean;
}
export interface Issue {
  severity: IssueSeverity;
  code: string;
  message: string;
  file?: string;
  estimatedTokens?: number;
}
export interface DependencyInfo {
  file: string;
  imports: string[];
  importedBy: string[];
  unresolvedLocal?: string[];
}
export interface ContextAnalysis {
  file: string;
  ownTokens: number;
  dependencyTokens: number;
  transitiveFiles: string[];
  transitiveTokens: number;
  amplification: number;
}
export interface CombinedContextAnalysis {
  selectedFiles: string[];
  contextFiles: string[];
  ownTokens: number;
  dependencyTokens: number;
  totalTokens: number;
}
export interface ContextCandidate {
  symbol?: SymbolMatch;
  file: string;
  score: number;
  reasons: string[];
}
export interface ContextCompilerResult {
  task: string;
  candidates: ContextCandidate[];
  selectedFiles: string[];
  rootFiles?: string[];
  context: CombinedContextAnalysis;
}
export type ExcerptStatus = "method-focus" | "resolved" | "selective-fallback" | "whole-file-fallback";

export interface ResolutionDiagnostic {
  path: string;
  kind: "depth-limit" | "builtin" | "package" | "missing-local" | "dynamic" | "unsupported" | "opaque" | "unresolved-symbol";
  reason: string;
  specifier?: string;
}

export interface ContextExcerpt {
  owner?: string;
  /** Marks the intact files in a selective-fallback bundle. */
  wholeFileFallback?: true;
  id: string;
  prerequisiteIds: string[];
  path: string;
  startLine: number;
  endLine: number;
  reason: string;
  source: string;
}
export interface TaskBudget {
  unresolvedLocal: { path: string; specifier: string }[];
  limit: number;
  usedTokens: number;
  requiredTokens: number;
  omittedTiedRoots: string[];
  suggestion?: string;
  requiredRoot: string | null;
  status: "no-matches" | "fits" | "required-over-budget";
  includedFiles: string[];
  omitted: { id: string; path: string; reason: "required-over-budget" | "budget-limit" }[];
}
export interface Report {
  budget?: TaskBudget;
  root: string;
  files: FileStat[];
  totalBytes: number;
  totalEstimatedTokens: number;
  issues: Issue[];
  contextAnalysis: ContextAnalysis[];
  dependencyGraph: DependencyInfo[];
  combinedContext?: CombinedContextAnalysis;
  contextCompiler?: ContextCompilerResult;
  excerptBundle?: {
    resolution: ExcerptStatus;
    diagnostics: ResolutionDiagnostic[];
    excerpts: ContextExcerpt[];
    estimatedTokens: number;
    wholeFileEstimatedTokens: number;
  };
  scopes?: {
    files: "task-selection";
    combinedContext: "task-context";
    issues: "task-selection-with-repository-dependencies";
    contextAnalysis: "task-selection-with-repository-dependencies";
    dependencyGraph: "repository";
  };
}
