# ai-context-lint

[![npm version](https://img.shields.io/npm/v/ai-context-lint.svg)](https://www.npmjs.com/package/ai-context-lint)
[![CI](https://github.com/iamYashSinha/ai-context-lint/actions/workflows/ci.yml/badge.svg)](https://github.com/iamYashSinha/ai-context-lint/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Estimate how much source context a repository or file brings into an AI coding task.
Give `ai-context-lint` a task description and it can select a starting set of files and
export their source to a Markdown bundle you can review and give to your coding agent.

## Quick start

Requires **Node.js 22.12 or later**. Run these from your repository:

```bash
npx ai-context-lint .
npx ai-context-lint . --task "Add retry support to the payment client" --output context.md
```

The first command reports estimated token costs and import hotspots. The second writes
the task, repository-relative paths, selection reasons, and full source to `context.md`.
Choose a new file in an existing directory. Add `--json` to keep JSON on stdout while
writing the bundle. `--task` and `--files` are mutually exclusive.

To try the first experimental declaration excerpts from a source checkout:

```bash
npm run dev -- test-repo --task "Change retry behavior in PaymentService" --excerpts --json --output retry-context.md
```

The excerpt pass starts from task-selected files and traces statically named local imports,
type references, and named re-exports across the selected dependency files. The payment
fixture follows `RetryPolicy` through `backoff.ts` to a delay helper and its options type in
`timing.ts`. It omits an unrelated exported function from that dependency. TypeScript path aliases are tracked
separately in issue #6.

#### Selective fallback

Try the checkout fixture from a source checkout. Use a new output filename on each run.

```sh
npm run dev -- tests/fixtures/checkout --task "Change checkout total" --excerpts --json --output checkout.md
```

Checkout calls a discount helper and prints a receipt. The receipt module re-exports
everything from its template module with `export *`. The compiler keeps both receipt
files intact. It can still drop shipping and price-history functions from pricing.
The checkout fixture measured 581 estimated Markdown tokens with v0.4.1 excerpts,
385 with selective fallback and 493 without excerpts. These totals include headings
and explanations. They do not measure a coding agent's token usage.

The JSON field `excerptBundle.resolution` describes how the compiler handled the bundle.

- `resolved` means normal declaration selection ran throughout.
- `selective-fallback` means a local wildcard re-export, namespace re-export or
  namespace import has a known target. Its module and transitive local dependencies
  stay intact, including shared dependencies and type-only links. These excerpts have
  `wholeFileFallback: true`. Other files still use normal declaration selection.
- `whole-file-fallback` means the whole selection must stay together. This happens
  when the fallback covers every file or when the compiler cannot safely bound a
  reference, for example with dynamic imports, unresolved local imports or syntax errors.

JSON includes token counts for both Markdown bundles, an `id` and sorted direct
`prerequisiteIds` for each excerpt. IDs identify source spans and are repeatable for
identical input. Follow links with a visited set to handle cycles and shared dependencies.
For whole-file fallback, prerequisites are unknown. Treat the bundle as a single unit.
Markdown includes the source, line ranges and reasons. Savings depend on whether
the remaining files contain removable declarations.

#### Task token budgets (experimental)

Use `--budget` with `--task` to limit the rendered Markdown. Try the checkout example
from a source checkout, using a new output filename each time.

```sh
npm run dev -- tests/fixtures/checkout --task "Change checkout total" --excerpts --budget 300 --output checkout.md
```

Budget mode uses compact headings instead of repeating the selection rationale. With
`--excerpts` it works on source spans and their prerequisite links. Without that flag,
it uses whole files and their known imports within the task context. Omitting
`--budget` preserves the original output.

1. Rank starting files by score, breaking ties in favor of public-looking paths, then index files, shallower paths and finally ascending path (UTF-16 code units).
   Require the first file and its transitive prerequisites. Keep a whole-file fallback
   bundle together when prerequisites are unknown.
2. Try the remaining starting files in order, skipping groups that do not fit.
   Shared prerequisites appear once. This is a greedy heuristic. It cannot guarantee
   an optimal selection or detect all runtime dependencies.
3. Count the complete Markdown using `o200k_base`, including the task, token counter,
   omission summary, paths, code fences, source and whitespace. The limit applies to
   the bundle, not JSON diagnostics or a model's total usage.

The limit accepts non-negative safe integers. If required context exceeds it, the
command exits with status 1 and returns no partial source. An explicit `--output`
then writes a **diagnostic only**. This diagnostic is outside the budget and may
exceed a very small limit. Check the exit status before passing the file to an agent.

With `--json`, inspect `budget.status` (`fits`, `no-matches` or `required-over-budget`), `limit`,
`usedTokens`, `requiredTokens`, `requiredRoot`, `includedFiles` and `omitted` inside
`budget`. The Markdown lists the omitted count and up to three paths if space permits.
JSON lists every omitted file or excerpt ID with a reason. The compiler and source
diagnostics still describe the original task selection. `excerptBundle.excerpts`
reflects the exported spans. The independent `--ci --max-tokens` source check runs
before budgeting.

The JS/TS graph follows static relative imports, re-exports and literal require calls. Budgeted Markdown warns about unresolved local imports. Check `budget.unresolvedLocal` for paths and specifiers, including when the required group exceeds the limit. A fit measures size only.

If no starting file has non-empty source, budget mode exits **2** with `no-matches`, zero used tokens and a retry suggestion. Any output file contains only the diagnostic. Without a budget, the original exit behavior is unchanged.

Ties use path heuristics. Tests, helper directories and internal paths rank lower. A partial coverage warning means at least one equally ranked starting file was dropped. See `budget.omittedTiedRoots` for their names.

Use a compound identifier such as `CheckoutTotal` or wrap a simple name in backticks. A matching top-level JS/TS declaration outside test paths adds 20 points once per file. Comments and references receive no declaration bonus. Multiple definitions can still match.

Inspect `excerptBundle.diagnostics` for the original selection, even if no excerpts fit. Entries identify the path, kind, reason and optional module specifier. Named and default imports from Node built-ins and package-shaped names retain the import without loading external code. Package-shaped aliases may be local in your build. Dynamic references and unresolved relative imports remain conservative.

[Checkout and payment measurements](tests/fixtures/budget/README.md)

For regular use, run `npm install -g ai-context-lint`, then use `ai-context-lint` directly.
Pass a directory path in place of `.` to scan another repository.

## From task to Markdown

To reproduce the payment retry example, use the repository's [sample project](https://github.com/iamYashSinha/ai-context-lint/tree/main/test-repo).
From a checkout, run `npm ci`, then:

```bash
npm run context:bundle -- test-repo --task "Add retry support to the payment client"
```

The shortcut writes to `context.md` by default. Append `--output demo-context.md` to choose
another file. Here's an excerpt from the generated Markdown showing one of the three files:

````markdown
# Task context bundle

## Task

```text
Add retry support to the payment client
```

## Source files

### ` "src/payment/RetryPolicy.ts" `

- Included in the compiler's selected files.
- Compiler signals (score 11): ` "filename: retry" `, ` "source: retry" `, ` "directory: payment" `

```ts
export class RetryPolicy {
  async execute<T>(operation: () => Promise<T>): Promise<T> {
    return operation();
  }
}
```
````

| File | Score | Why it enters the context |
| --- | ---: | --- |
| `PaymentClient.ts` | 12 | Its filename and source match `payment` and `client`. |
| `RetryPolicy.ts` | 11 | Its filename and source match `retry`, and its directory matches `payment`. |
| `HttpClient.ts` | 6 | `PaymentClient.ts` imports it, so it enters even below the starting-file cutoff of 10. |

Look for **Task-specific context** in the report. This example includes **3 files and
267 estimated source tokens**, including the HTTP client's 191 tokens. The separate
repository diagnostics show what individual files can pull in through the full import graph.

To see the report on its own, run `npm run build`, then:

```bash
node dist/cli.js test-repo --task "Add retry support to the payment client"
```

## How it works

1. Scan supported source files, map local imports, and estimate source tokens.
2. When you provide a task, the experimental Context Compiler scores files using task
   intent and matches in paths and source code. It starts from strong matches, follows
   their imports, and counts each file once. Interface-change tasks can also include
   relevant direct callers.
3. Read the report or export the selected source to Markdown.

Selection is heuristic and can miss relevant files or include unnecessary dependencies.
Token counts estimate source size. Actual model usage depends on the model and what
your agent sends.

## Inspect repository context

| To… | Run |
| --- | --- |
| Scan the repository | `ai-context-lint .` |
| Check one file and its imports | `ai-context-lint . --files src/payment/PaymentService.ts` |
| Get a machine-readable report | `ai-context-lint . --json` |
| Enforce a token budget | `ai-context-lint . --ci --max-tokens 50000` |

**Context amplification** is the total estimated context tokens divided by the file's
own tokens. In the sample repository, `PaymentService.ts` starts at 71 tokens and
reaches 338 with its imports, or **4.76×** its own size. Shared dependencies count once
when analyzing multiple files.

CI exits with status 1 if the budget is exceeded. Add this step to a GitHub Actions job
after checkout and Node.js setup:

```yaml
- name: Check AI context cost
  run: npx ai-context-lint . --ci --max-tokens 50000
```

<details>
<summary>Report fields, findings, and export behavior</summary>

### Reports

In JSON, these totals are in `combinedContext` (also available as `contextCompiler.context`).
`files`, `totalBytes`, and `totalEstimatedTokens` describe the task-selected files themselves.
The separate repository dependency diagnostics show findings and per-file import costs for
those files using the full repository graph. These costs can include files outside the task
context. JSON exposes them as `issues`, `contextAnalysis`, and `dependencyGraph`, with
`scopes` describing each section.

Token estimates use the `o200k_base` tokenizer. Actual usage depends on the model.

| Code                | Meaning                                                      |
| ------------------- | ------------------------------------------------------------ |
| `CONTEXT_HOTSPOT`   | Transitive context is at least 3× the file's own token count |
| `LARGE_FILE`        | A source file is at least ~10,000 tokens                     |
| `GENERATED_FILE`    | A generated file contributes significant context             |
| `GENERATED_CONTEXT` | Generated files are a large share of repository tokens       |
| `NO_CODE`           | No supported source files were found                         |

### Export behavior

Markdown files use the same paths as `combinedContext.contextFiles`, sorted and deduplicated.
If the task has no matches, the bundle includes the task and an empty-selection message.
Output paths are relative to the current working directory. File errors go to stderr and
return a nonzero status. When a CI budget is set, the CLI checks it before writing the bundle.

</details>

<details>
<summary>Compiler scoring, limitations, and benchmarks</summary>

#### Task intent and scoring

The compiler recognizes interface changes first, then testing, bug-fix, refactor, and explanation
keywords in that order. Other descriptions use keyword scoring alone. For the four non-interface
intents, recognized intent words are dropped from the topic. Testing also drops common request
words such as `write`, `related`, and `unit`.

- Each topic term adds **5** for a filename-stem match or a meaningful directory match, with the
  filename taking precedence. A source match adds **1**, up to **4** per file. This prevents a single
  path hit plus common words in a long report from reaching the threshold alone. Common structural and
  fixture directories such as `src`, `fixtures`, and `test-repo` provide no directory points.
  Test directories identify test files and provide no directory points.
- Matching preserves Unicode accents and normalizes equivalent spellings. When splitting
  camel case would leave only short parts, the compiler keeps the compound (for example,
  `dbIO`). It can also match a single path segment made of short letter or number groups,
  such as `db-io` or `ip_v4`. Separate directories never get joined.
- Testing, bug-fix, refactor, and explanation add **5** to implementation files whose paths
  match every topic term. Testing adds **10** to a conventional test file whose path matches
  every topic term or which directly imports a qualifying implementation file. Conventional
  tests include `*.test.*`, `*.spec.*`, `test_*`, `spec_*`, and files under `tests` or `__tests__`.
- Generated files lose **5**, floored at zero. A score of **10** qualifies a file as a starting
  point for dependency expansion. Testing starts from implementation and related tests.
  Bug-fix, refactor, and explanation start from implementation. Import traversal from a
  starting file follows the dependency graph as usual.
- Candidates sort by descending score, then by path. Each score contribution has a reason.

**Experimental limitations:** Keyword matching cannot determine actual business impact,
and including the complete transitive import closure can over-select dependencies.
Classification uses fixed keywords with fixed precedence, so mixed requests or keywords inside
symbol names can be misclassified. Test discovery depends on naming conventions and recognized
direct imports. A test related only through an indirect import or a source mention can be missed.

For interface-change tasks, task-matching direct callers can contribute one additional import hop.
The compiler checks referenced named bindings from local imports already present in the dependency
graph. It matches imported symbol names against task keywords, preferring keywords outside the
strongly matched file paths when available. Additional modules are counted once across callers.
Dependencies already reachable from strong matches retain their full transitive context.

This is lexical evidence and cannot establish which symbols affect the changed contract.
Comments, strings, and shadowing can produce false positives. Default and namespace bindings,
dynamic imports, path aliases, and dependencies beyond that extra hop can be missed.

To benchmark, run the built CLI against an unchanged checkout of `fca41e4` using
`--task "Change the context compiler result interface" --json`. Both the baseline and the
updated compiler returned the same five files and 3,839 unique estimated tokens on that snapshot.
The regression fixture separately verifies that relevant imports can enter the context and
that a shared import counts only once.

#### Phase 6 CLI comparison

Run each CLI against the same checkout of `6de0e71` with
`node <build>/cli.js <checkout> --task "<prompt>" --json`. Compare
`contextCompiler.candidates` and `contextCompiler.context`.

| Prompt | Before | Phase 6 |
| --- | --- | --- |
| `write a payment related test` | 4 files, 338 unique tokens. `PaymentClient.ts` got 5 points from `path: test`. | The same 4 files and 338 tokens. `PaymentClient.ts` gets 5 intent points for matching the payment topic. `tests/cli.test.ts` falls from 7 to 1 and stays outside the context. |
| `Change the context compiler result interface` | 7 files, 5,809 unique tokens. | The same files and token count, including the direct callers. Path reasons identify the filename. |
| `Explain the payment service` | 4 files, 338 unique tokens. `PaymentService.ts` scores 12. | The same 4 files and 338 tokens. `PaymentService.ts` scores 17 and its imports still supply the supporting files. |

The benchmark checkout has no payment-specific test file. The regression fixture adds a named
payment spec, a smoke test that directly imports the payment implementation, and an unrelated CLI
test with a payment mention. The compiler includes both related tests and excludes the CLI test.

</details>

<details>
<summary>Architecture and supported source files</summary>

### Architecture

```text
scan
  ↓
dependency graph
  ↓
transitive context
  ↓
token analysis
  ↓
findings
  ↓
report / CI
```

| Module            | Role                                                                    |
| ----------------- | ----------------------------------------------------------------------- |
| `scanner.ts`      | Finds supported source files and collects file statistics               |
| `tokenizer.ts`    | Calculates token counts using `o200k_base`                              |
| `dependencies.ts` | Parses local imports into a directed dependency graph, including cycles |
| `context.ts`      | Walks transitive dependencies and calculates combined context           |
| `context-compiler.ts` | Scores task candidates and expands the selected context |
| `context-bundle.ts` | Writes the selected context as Markdown |
| `analyzer.ts`     | Emits issues for file size, generated noise, and context amplification  |
| `reporter.ts`     | Produces the human-readable report                                      |
| `cli.ts`          | Handles command-line options, JSON output, and CI checks                |

Supported extensions include JavaScript/TypeScript, Python, Go, Rust, Java, C/C++, and several other common source types.

Common generated and dependency directories such as `node_modules`, `dist`, `build`, `coverage`, and `vendor` are ignored.

</details>

## Development

```bash
npm ci
npm run build
npm test
npm run dev -- ./test-repo
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) for setup and review expectations.

## Roadmap

Planned work includes configurable ignore rules and hotspot thresholds, better TypeScript
module resolution, and more guidance for reducing context amplification. A future
Context Profiler could show which files coding agents use on real tasks.

## License

[MIT](./LICENSE) © 2026 Yash Sinha
