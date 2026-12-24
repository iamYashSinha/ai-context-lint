# Changelog

All notable changes to this project will be documented here.

## [Unreleased]

## [0.6.0] - 2026-12-24

### Added

- Experimental `--focus-method` for `--task` with `--excerpts --budget`. Follow one qualified class method up to four local calls deep. Markdown marks the trace as partial and JSON reports call sites that were skipped. Spare budget can include up to three matching test examples ([#74](https://github.com/iamYashSinha/ai-context-lint/pull/74)).
- [Ten paired Luxon trials](benchmarks/real-issues/LUXON.md) and a compatibility checker covering times with and without AM or PM.

### Changed

- Task ranking recognizes qualified class methods, exported function parameters and class property uses. A competing local flag gets less weight. JSON includes the strongest symbol match and its line ([#72](https://github.com/iamYashSinha/ai-context-lint/pull/72)).
- When required context exceeds the budget, the CLI, JSON and Markdown point to the matched symbol location when available. Refusals still export no source.

## [0.5.0] - 2026-12-24

### Added

- Set a Markdown token limit with `--task --budget <tokens>`, with or without `--excerpts`. The highest-ranked starting file and its known prerequisites stay together. JSON reports usage, required tokens, included files and omissions ([#59](https://github.com/iamYashSinha/ai-context-lint/pull/59)).
- Budget mode reports `fits` (exit 0), `required-over-budget` (exit 1) or `no-matches` (exit 2). A refusal emits no source. Check the exit code before sharing an output file (#60).
- Inspect `excerptBundle.diagnostics` even when no source fits. Static named and default imports from built-ins and packages stop at the import boundary (#64).

### Changed

- Selective fallback keeps known wildcard and namespace dependency groups intact while trimming independent code. Unbounded references still keep the entire selection together (#58).
- Exact top-level JS/TS declarations can qualify a generic filename for selection. Budget ties favor public entry paths and report omitted tied roots (#61, #63).

### Fixed

- Follow multiline imports, re-exports, relative directory indexes and declaration files. Keep retained bindings linked after trimming unused callers. Report unresolved local edges in budget mode (#62).

## [0.4.1] - 2026-12-22

### Fixed

- Preserve accented words and short compound identifiers in task matching. Match compact names against hyphenated or underscored path segments and cap source points at four per file.

## [0.4.0] - 2026-12-21

### Added

- Experimental `--excerpts` mode for task context. Include declaration excerpts with source locations and compare the estimated token cost of the rendered Markdown against whole files.

- Follow named imports, type references, and named re-exports in experimental task excerpts, with whole-file fallback for unresolved references.

- Excerpt JSON reports stable per-bundle IDs, direct prerequisite links, and explicit whole-file fallback for budget selection.

## [0.3.0]

### Added

- Experimental `--task <description>` mode selects likely relevant source files using task intent, path and source matches, and dependency information.
- `--task ... --output <path>` exports the compiled task context as Markdown with full source, repository-relative paths, and selection rationale. Each path appears once, including task-relevant dependencies.
- `npm run context:bundle` is a development shortcut that exports to `context.md` by default.

### Changed

- Task reports distinguish the selected context from repository dependency diagnostics. Markdown export preserves the existing text and JSON stdout reports.
- The CLI now requires Node.js 22.12 or later due to its Commander dependency.

## [0.1.1] - 2026-10-02

### Added

- GitHub repository, homepage, and issue links in package metadata so npm points at the source repo
- README, contributing guide, changelog, issue templates, and CI workflow

## [0.1.0] - 2026-10-02

### Added

- Repository source scanning
- Estimated token calculation
- Generated-file detection
- Large-file detection
- Dependency graph analysis
- Transitive context analysis
- Context amplification detection
- Combined context analysis for selected files
- CLI and JSON output
- Circular dependency handling
- npm package distribution
