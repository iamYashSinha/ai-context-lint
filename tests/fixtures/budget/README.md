# Phase 9B · Task budget measurements

Measured on 24 December 2026 with Node 22.23.3. Counts use the complete Markdown
encoded with `o200k_base`. The baseline is the published ai-context-lint@0.3.0 CLI.
The previous excerpt mode is commit 8e7e726. At the initial budget implementation, all three unbudgeted excerpt
outputs matched that commit. With #63 the unbudgeted payment bundle is 913 tokens because the ranking explanation now names the matching declaration. The compact output remains 623.

| Task | v0.3.0 whole | Previous excerpts | Excerpts at 999 | Excerpts at 300 |
|---|---:|---:|---:|---:|
| Checkout total | 493 | 385 | 220 | 220 |
| Checkout with optional audit | 637 | 548 | 319 | 242 |
| Payment retry | 950 | 903 | 623 | No source, 623 required |

The four-file checkout keeps the same source in both excerpt modes. Compact formatting
accounts for the 165-token difference. At 219 the compiler refuses to cut the
receipt dependency chain. The extended example adds a second root that shares
pricing. Both roots score 12. Path order puts checkout first. At 300 the audit
report drops out, and the output names it in the omission summary.

## Reproduce

From the repository root, run `npm ci` and `npm run build`. In a fresh directory
copy the four files in `tests/fixtures/checkout` and add the adjacent
`CheckoutTotalAudit.ts.txt` as `CheckoutTotalAudit.ts` for the extended example.
The test suite creates this copy automatically. Use a separate output path per run.

```sh
npx --yes ai-context-lint@0.3.0 tests/fixtures/checkout --task "Change checkout total" --output whole.md
node dist/cli.js tests/fixtures/checkout --task "Change checkout total" --excerpts --output excerpts.md
node dist/cli.js tests/fixtures/checkout --task "Change checkout total" --excerpts --budget 300 --output budget.md
node --input-type=module -e 'import {readFileSync} from "node:fs"; import {estimateTokens} from "./dist/tokenizer.js"; for (const f of process.argv.slice(1)) console.log(f, estimateTokens(readFileSync(f, "utf8")))' whole.md excerpts.md budget.md
```

Repeat with the extended directory and both limits. For payment use `test-repo`
and the task `Change retry behavior in PaymentService`. These are document sizes.
They do not measure model accuracy, billing or actual agent token use.
