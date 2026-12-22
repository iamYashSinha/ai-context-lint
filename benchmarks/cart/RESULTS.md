# Does giving Codex the relevant code help?

On this nine-file shopping cart, ai-context-lint excerpts reduced total tokens by **66.7%** and estimated API cost by **50.1%** across ten pairs. The task was to raise a discount from 10% to 15% without changing eligibility, rounding or receipts. Every proposed edit passed the same six offline checks.

The excerpt included the exact line to edit. This is a favorable case for extraction. Repeating it tests consistency on one task. It cannot predict savings on a larger project.

[Download the three-page report](report.pdf) · [View the graphic](summary.png) · [Inspect all 20 records](trials.json)

<img src="summary.png" alt="Mean tokens per session fell from 42,281 to 14,087. Both approaches proposed the same fix in every pair." width="480">

## What changed?

The direct sessions each ran two shell commands. With the excerpts, Codex could see the line it needed immediately and ran no commands. Each session proposed a change. We applied and tested those proposals separately.

| Across ten sessions per approach | Direct prompt | With excerpts |
|---|---:|---:|
| Cached input | 396,942 | 119,040 |
| Uncached input | 24,463 | 21,392 |
| Output | 1,405 | 440 |
| Total tokens | 422,810 | 140,872 |
| Estimated API cost | $0.14236 | $0.07099 |
| Mean elapsed time | 10.00 s | 6.47 s |

Elapsed time includes excerpt preparation and excludes offline checks. It can vary with network and service conditions.

## Ten fresh pairs · 22 December 2026

Both sessions could search the project. Only the excerpts session received prepared context. We alternated order, excluded the earlier pilot and kept all 20 results.

| Pair | First | Direct tokens | Excerpt tokens | Direct USD¹ | Excerpt USD¹ | Tokens saved | Cost saved |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | direct | 45,070 | 14,090 | 0.0163270 | 0.0071048 | 68.7% | 56.5% |
| 2 | excerpts | 42,010 | 14,088 | 0.0140466 | 0.0071008 | 66.5% | 49.4% |
| 3 | direct | 41,905 | 14,088 | 0.0137950 | 0.0071008 | 66.4% | 48.5% |
| 4 | excerpts | 41,972 | 14,084 | 0.0139618 | 0.0070928 | 66.4% | 49.2% |
| 5 | direct | 41,990 | 14,086 | 0.0140698 | 0.0070968 | 66.5% | 49.6% |
| 6 | excerpts | 41,974 | 14,090 | 0.0139426 | 0.0071048 | 66.4% | 49.0% |
| 7 | direct | 41,917 | 14,086 | 0.0138046 | 0.0070968 | 66.4% | 48.6% |
| 8 | excerpts | 41,980 | 14,086 | 0.0139866 | 0.0070968 | 66.4% | 49.3% |
| 9 | direct | 41,911 | 14,088 | 0.0137998 | 0.0071008 | 66.4% | 48.5% |
| 10 | excerpts | 42,081 | 14,086 | 0.0146306 | 0.0070968 | 66.5% | 51.5% |

¹ Estimated API equivalents from measured usage. These sessions ran on a ChatGPT plan.

- Token savings ranged from 66.4% to 68.7% with a median of 66.4%. Direct first gave 66.9% in aggregate and excerpts first gave 66.5%.
- Cost savings ranged from 48.5% to 56.5% with a median of 49.2%. Direct first gave 50.6% in aggregate and excerpts first gave 49.7%.

Uncached input fell by 12.6%. Most of the token gap was cached input. Fresh sessions can still share cached prefixes. Compare group totals before rounding. Cached input counts inside input and reasoning counts inside output.

## Reproduce and audit

Use ai-context-lint 0.4.0 (b277c14), Node 22.23.3 and Codex CLI 0.157.1. The [runner](run.mjs) requests GPT-6 Sol with low reasoning in a fresh read-only copy of the [shop](shop) each time. It asks for a one-line proposal. The [verifier](verify.mjs) allows the known safe replacement and checks it offline. The agents do not edit or test the project themselves.

[Usage, commands and answers](trials.json) · [Rate calculation](score.mjs) · [OpenAI prices](https://developers.openai.com/api/docs/models/gpt-6-sol)

Per million tokens we used $2 for uncached input, $0.20 for cached input and $10 for output. No cache writes were reported. Estimates exclude local compute.

From the project root, verify the saved results without a model call.

~~~sh
node benchmarks/cart/verify.mjs
node benchmarks/cart/summarize.mjs
~~~

To spend plan allowance on a new set, build the project and use a new output path. The runner resumes an incomplete file.

~~~sh
npm ci
npm run build
node benchmarks/cart/repeat.mjs new-trials.json
node benchmarks/cart/summarize.mjs new-trials.json
~~~
