# Changelog

All notable changes to this project will be documented here.

## [Unreleased]

### Added

- Opt-in `--task --budget <tokens>` for whole files or excerpts. Count rendered Markdown, preserve known prerequisites and report omissions or an infeasible limit.

### Changed

- Link retained named imports to their declarations even when the original caller was trimmed. Resolve local declaration files (#62).

- Keep excerpt diagnostics on refusal and stop static symbol tracing at external bindings. (#64)

- Reward exact JS/TS declarations in task retrieval, including generic filenames. (#63)

- Prefer public entry points on score ties and identify omitted tied roots. (#61)

- Return a distinct no-match result for budget requests without usable source. (#60)

- Follow multiline JS/TS imports, re-exports and relative directory indexes. Warn about missing local modules. (#62)

- Experimental `--excerpts` now keeps local wildcard and namespace modules and their dependencies intact while trimming independent code. JSON reports `selective-fallback` and marks affected excerpts with `wholeFileFallback: true`. Unbounded cases still keep the entire selection.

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
