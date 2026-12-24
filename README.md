# ai-context-lint

[![npm version](https://img.shields.io/npm/v/ai-context-lint.svg)](https://www.npmjs.com/package/ai-context-lint)
[![CI](https://github.com/iamYashSinha/ai-context-lint/actions/workflows/ci.yml/badge.svg)](https://github.com/iamYashSinha/ai-context-lint/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Estimate how much source context a repository or file brings into an AI coding task.
Give `ai-context-lint` a task description and it can select a starting set of files and
export their source to a Markdown bundle you can review and give to your coding agent.

[Documentation](https://ai-context-lint-docs.vercel.app/) · [CLI reference](https://ai-context-lint-docs.vercel.app/cli/) · [Benchmarks](#benchmarks) · [Changelog](https://github.com/iamYashSinha/ai-context-lint/blob/main/CHANGELOG.md)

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

## Task budgets (v0.5.0+)

How much code can you send to your assistant in 2,000 tokens? Replace the example
task with a change in your repository. Use a fresh output path for each run.

```bash
npx ai-context-lint . --task "Change checkout total" --excerpts --budget 2000 --json --output checkout.md
```

`--budget` limits the complete Markdown file, including headings, paths, code fences,
the task and omission notes. Remove `--excerpts` to select whole files. Remove
`--budget` to get the original detailed explanations. Both flags require `--task`.

| Exit | JSON `budget.status` | What to do |
| --- | --- | --- |
| 0 | `fits` | Review the included code, omissions and unresolved imports before sharing. |
| 1 | `required-over-budget` | Increase the limit to at least `budget.requiredTokens` or narrow the task. |
| 2 | `no-matches` | Check the directory and try a filename or exact symbol name. |

These are budget outcomes. Other CLI errors can also exit 1. On either budget
refusal, `--output` writes only a diagnostic, which can exceed a tiny limit.
Check the exit code before passing the file to an agent. Review source for secrets.

The highest-ranked starting file and its known prerequisites must fit together.
Ties favor public-looking paths, index files and shallower paths, then path order.
The compiler tries each remaining group in rank order, skips groups that exceed the
limit and counts shared dependencies once. This greedy selection can miss useful code.

- Read `budget.usedTokens`, `requiredRoot`, `includedFiles` and `omitted` for the export.
  `budget.omittedTiedRoots` identifies equally ranked alternatives that were dropped.
- Check `budget.unresolvedLocal` for missing relative imports. A size fit cannot guarantee complete coverage.
- `--ci --max-tokens` checks estimated source size **before** Markdown selection.
  The Markdown limit does not cap model usage, tool calls or billing.

## Try the checkout example

From a [source checkout](https://github.com/iamYashSinha/ai-context-lint), run
`npm ci` and `npm run build`. Then compare the same task three ways.

```bash
node dist/cli.js tests/fixtures/checkout --task "Change checkout total" --output whole.md
node dist/cli.js tests/fixtures/checkout --task "Change checkout total" --excerpts --output excerpts.md
node dist/cli.js tests/fixtures/checkout --task "Change checkout total" --excerpts --budget 300 --output compact.md
```

| Export | Estimated Markdown tokens | What changed |
| --- | ---: | --- |
| Whole files | 493 | All four files, including unrelated functions |
| Excerpts | 385 | Keeps the receipt modules intact and trims unrelated pricing functions |
| Excerpts with a 300-token budget | 220 | Same retained code with shorter headings and notes |

At 219 tokens the command refuses to cut the receipt dependency chain.
[More measurements and reproduction steps](https://github.com/iamYashSinha/ai-context-lint/blob/main/tests/fixtures/budget/README.md)

## Benchmarks

We tried **10 real bugs across 5 JavaScript and TypeScript projects** in 30 fresh Codex sessions.
With v0.5.0 budgeted excerpts, proposed fixes passed focused checks on **8/10 issues**,
the same count as direct prompting. Whole files passed 9/10.

Budgeted sessions used **11.6% fewer total tokens** than direct prompting, but their
estimated cost rose **13.1%** because more input was uncached. Only 6 of 10 budgeted
sessions received a bundle. The others continued with the prompt alone.

[See the results, individual issues and raw measurements](https://github.com/iamYashSinha/ai-context-lint/blob/main/benchmarks/real-issues/README.md).
The report also covers a separate offline check of the ranking changes in [#72](https://github.com/iamYashSinha/ai-context-lint/pull/72).

**Experimental method focus.** Across ten pairs on Luxon #1625, 8/10 focused proposals and 2/10 direct proposals passed all checks. Total session tokens were 34.2% lower and estimated cost was 29.8% higher with focused context.
[Read the single-issue comparison](https://github.com/iamYashSinha/ai-context-lint/blob/main/benchmarks/real-issues/LUXON.md).

## How excerpts work

For JS and TS, `--excerpts` follows named local references, types and re-exports.
In the [payment example](https://github.com/iamYashSinha/ai-context-lint/tree/main/test-repo),
`RetryPolicy` reaches a delay helper and its options through `backoff.ts`.
An unrelated receipt formatter can be left out.

```bash
node dist/cli.js test-repo --task "Change retry behavior in PaymentService" --excerpts --json --output retry.md
```

Read `excerptBundle.resolution` to see which code could be trimmed.

- `resolved` means the compiler selected declarations normally.
- `selective-fallback` keeps a known wildcard or namespace module and its local
  dependencies intact. These excerpts carry `wholeFileFallback: true`.
  Independent files can still be trimmed.
- `whole-file-fallback` keeps the selection together when the dependency boundary
  is unclear, for example with dynamic imports, missing local modules or syntax errors.

Each exported excerpt has an `id`, line range and direct `prerequisiteIds`.
Follow links with a visited set to handle cycles. Treat whole-file fallback as one unit.
`excerptBundle.diagnostics` identifies the affected paths and reasons even on refusal.
Static named and default imports from Node built-ins and package-shaped names stop
at the import. Local aliases can look like packages. See [#6](https://github.com/iamYashSinha/ai-context-lint/issues/6).

### Follow one method (experimental, v0.6.0+)

If a dependency tree exceeds your budget, try naming one method on a top-level
JS or TS class. From the CLI repository root, try the included payment example.

```bash
npx ai-context-lint@0.6.0 test-repo --task "Inspect PaymentService.processPayment" --excerpts --focus-method --budget 2000 --output focus.md
```

In your own repository, replace `test-repo` with `.` and use a class and method
from your code. A typical use is to find the helpers behind a public method
before opening the full files. Review the warnings in the exported Markdown.

This reading aid follows local calls and constructors up to four calls deep.
It uses the TypeScript checker to follow aliases and static namespace calls.
The class name is case-insensitive, the method name is exact, and missing or
ambiguous targets fail. The trace fits as a unit or exports no source.
Ordinary `--excerpts` behavior stays unchanged.

Once the trace fits, spare budget can include up to three existing `test(...)` or
`it(...)` examples. The compiler looks for a direct call like `Receipt.parse(...)`
and task terms in the title or body. It considers 32 ranked JS/TS test files
outside the selected import graph, skips examples over 1,800 characters and tries
the six highest-scoring matches. Receiver names can collide, and aliased or
instance calls may be missed. These examples are unverified source snippets.
Review them before sharing. JSON marks them with `reason: "Related test example"`.
`requiredTokens` covers the trace alone and `usedTokens` includes any examples.

**This is partial context.** Imports, types, fields, callbacks, runtime dispatch
and side effects can be missing. A `fits` result only describes the size of the
trace. With `--json`, look for `excerptBundle.resolution` equal to `method-focus`.
Inspect `diagnostics` for call sites that hit the depth limit or lacked a unique
local implementation. [See the two measured examples](https://github.com/iamYashSinha/ai-context-lint/blob/main/benchmarks/real-issues/README.md#focused-method-replay).

## From task to Markdown

```bash
node dist/cli.js test-repo --task "Add retry support to the payment client" --output payment.md
```

The sample selects `PaymentClient.ts` and `RetryPolicy.ts` with 12 points each.
Following their imports adds `HttpClient.ts`, `backoff.ts` and `timing.ts`.
The five files total **549 estimated source tokens** before Markdown formatting.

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
reaches 620 with its imports, or **8.73×** its own size. Shared dependencies count once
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

Unbudgeted whole-file exports use the same paths as `combinedContext.contextFiles`, sorted and deduplicated.
Without a budget, if the task has no matches, the bundle includes the task and an empty-selection message.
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
- JS/TS files outside test paths get their strongest matching symbol bonus once.
  - **25** for a method with a body on the named class. For `ledger.post`, the owner
    matches `Ledger` regardless of case and the method must be spelled `post`.
  - **20** for a top-level declaration matching a compound identifier like
    `PaymentService` or a name wrapped in backticks. A local `let` or `var` gets
    **4** when a qualifying class uses the same property.
  - **10** when the task, filename stem and exported declaration share a term and
    either two distinct function parameters match task words or a class uses a
    matching compound or backtick-quoted property. These signals recognize direct
    ES exports and `module.exports = Name`. They do not follow runtime assignments.
- For example, “Fix invoice total and currency” can find `buildInvoice(total, currency)`
  in `invoice.js`. A comment mentioning both words earns no parameter bonus.
  Inspect `contextCompiler.candidates[].symbol` in JSON for the evidence, points
  and one-based line. If the required code exceeds the budget, a matched symbol
  gives you a location to inspect in the refusal message. The actual bug can be elsewhere.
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
| `task-symbols.ts` | Finds declaration, method, parameter and property evidence for ranking |
| `method-tests.ts` | Ranks optional examples that call the requested method |
| `method-context.ts` | Traces a bounded set of local calls from a named method |
| `context-excerpts.ts` | Traces local declarations and records fallback diagnostics |
| `task-budget.ts` | Selects prerequisite groups and measures the rendered Markdown |
| `context-bundle.ts` | Writes the selected context as Markdown |
| `analyzer.ts`     | Emits issues for file size, generated noise, and context amplification  |
| `reporter.ts`     | Produces the human-readable report                                      |
| `cli.ts`          | Handles command-line options, JSON output, and CI checks                |

Supported extensions include JavaScript/TypeScript, Python, Go, Rust, Java, C/C++, and several other common source types.

The dependency graph follows static JS/TS relative imports, re-exports and literal `require` calls, including multiline imports and directory indexes. Other languages receive file-level estimates.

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
