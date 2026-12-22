# Phase 9 engineering journal · 2026-12-22

Can giving Codex a prepared excerpt reduce the cost of solving a small cart task?

See the [10-pair benchmark and reproduction steps](RESULTS.md) for the follow-up with alternating order. The pilot below is excluded from those totals.

## First paired trial

Used ai-context-lint 0.4.0 (b277c14), Node 22.23.3, Codex CLI 0.157.1 and GPT-6 Sol with low reasoning. Two ephemeral read-only sessions got fresh copies of the same nine-file shop. Both could search it. The direct run went first. The second prompt included the Markdown produced by the demo query “Change the discount in my cart” with --excerpts. Both received the same specific request to change 10% to 15% while preserving eligibility, rounding and receipt formatting. See [the runner](run.mjs) for exact wording.

| Codex turn | Direct | With excerpts |
|---|---:|---:|
| Input including cache | 41,795 | 14,042 |
| Cached input | 39,487 | 11,904 |
| Uncached input | 2,308 | 2,138 |
| Output | 134 | 44 |
| Input + output | 41,929 | 14,086 |
| Estimated standard API USD | 0.0138534 | 0.0070968 |
| Elapsed seconds | 12.050 | 6.344 |
| Shell commands | 2 | 0 |

Direct searched for the discount and read pricing.ts. The excerpt already contained the target line. Both proposed the identical one-line fix. We verified each independently on five cart cases and receipt output. This tests proposing a patch, not a full agent editing and testing session. Elapsed time includes 408 ms of excerpt preparation in the second run and excludes offline verification.

[Recorded usage and answers](pilot.json) come from the completed turn and item events. Token counts include repeated input from tool interactions. The demo's 495 and 337 figures estimate Markdown size only. The direct run received neither bundle.

[GPT-6 Sol rates](https://developers.openai.com/api/docs/models/gpt-6-sol) per million tokens on the trial date give (uncached × $2 + cached × $0.20 + output × $10) / 1,000,000. Both reported zero cache writes. We corrected the preliminary cached-rate calculation offline from the recorded counts. ChatGPT plan usage does not report a per-run dollar charge.

The observed gap is dominated by cached input. Uncached input fell by only 170 tokens. Session startup, tool use, cache reuse and ordering can affect results. Repeat in both orders and add harder tasks before making a general savings claim.

## Reproduce

From a built checkout with Node 22.23.3 or newer, replay the saved results offline.

~~~sh
node benchmarks/cart/verify.mjs
~~~

The verifier accepts only the exact known edit before running the fixture. Equivalent alternative edits require manual review. For a new paid or plan-metered pair, sign in to Codex CLI and run the following from the project root. These commands print new records and leave the pilot intact.

~~~sh
npm run build
node benchmarks/cart/run.mjs direct
node benchmarks/cart/run.mjs excerpts
~~~
