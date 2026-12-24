# Luxon #1625 · Ten paired agent trials

24 December 2026 · [Issue](https://github.com/moment/luxon/issues/1625) · [Session measurements](luxon-sessions.csv) · [Compatibility checks](check-luxon.mjs)

We asked an agent to reject `18:30 AM` while preserving valid times. A subtle failure
was rejecting `13:30` with the format `h:mm` even when no AM or PM was supplied.
The first seven checks alone missed that regression.

| Across ten attempts each | Direct | Focused |
|---|---:|---:|
| Edits applied | 10/10 | 10/10 |
| Passed seven original checks | 8/10 | 10/10 |
| Also matched all 150 compatibility inputs | 2/10 | 8/10 |
| Total session tokens | 862,720 | 567,552 |
| Median tokens per session | 85,393 | 53,692.5 |
| Uncached input | 74,093 | 165,663 |
| Cached input | 780,984 | 393,476 |
| Output | 7,643 | 8,413 |
| Estimated cost (USD) | $0.3808 | $0.4942 |
| Mean elapsed seconds | 25.8 | 24.0 |
| Shell commands | 40 | 13 |

Total tokens were 34.2% lower with focused context. Estimated cost was 29.8% higher.
The focused run used fewer tokens in 10/10 pairs and cost less in 0/10.
Both passed in 2 pairs. Only focused passed in 6, only direct passed in 0, and neither passed in 2.

## Individual trials

In pairs 2 and 8, both edits rejected the same 12 valid inputs without AM or PM.
Direct edits in pairs 4 and 6 also failed original checks. A pass requires an applicable edit and all checks. Counts in parentheses show
matches out of 150. An edit that could not be applied has no compatibility score.

| Pair | First | Direct | Focused | Direct tokens | Focused tokens |
|---|---|---|---|---:|---:|
| 1 | direct | passed (150) | passed (150) | 110,802 | 53,156 |
| 2 | focused | compatibility failure (138) | compatibility failure (138) | 107,826 | 54,981 |
| 3 | direct | passed (150) | passed (150) | 90,945 | 53,778 |
| 4 | focused | original checks failed (124) | passed (150) | 66,715 | 53,381 |
| 5 | direct | compatibility failure (138) | passed (150) | 65,936 | 53,355 |
| 6 | focused | original checks failed (124) | passed (150) | 83,213 | 81,017 |
| 7 | direct | compatibility failure (138) | passed (150) | 65,964 | 53,607 |
| 8 | focused | compatibility failure (138) | compatibility failure (138) | 100,533 | 52,913 |
| 9 | direct | compatibility failure (138) | passed (150) | 85,033 | 55,804 |
| 10 | focused | compatibility failure (138) | passed (150) | 85,753 | 55,560 |

## How to interpret this comparison

We used GPT-6 Sol at low reasoning effort via Codex CLI 0.157.1 and Node 22.23.3.
Twenty fresh read-only sessions used identical copies of the [pre-fix code](https://github.com/moment/luxon/tree/8a798d11be628373a5f7742391162950e5b222be).
The order alternated by pair. Both arms received the [same title and acceptance criteria](tasks.json)
and could search locally for up to 240 seconds. We requested one JSON edit proposal
per attempt with unique source anchors. No agent could run tests, see the grader
or iterate after feedback. Unapplied edits count as failures.

The focused prompt appended the CLI Markdown generated with the title and
`--excerpts --focus-method --budget 16000`. The [merged CLI](https://github.com/iamYashSinha/ai-context-lint/commit/3f3168505356c3d3e93b0fb74d854c84c7186acc) reproduced it byte for byte.
The 11,115-token trace plus three existing tests and a review note measured 11,805
tokens. This fixed bundle was prepared once. Elapsed time includes its 804 ms
preparation estimate per focused session and excludes independent grading.
Each proposed edit was evaluated against a fresh checkout. The [upstream fix](https://github.com/moment/luxon/commit/aeb07e37399b3d5ecbbb11b484ea844a6caf50c0)
provided expected validity, hour and minute for the 150 comparisons.

Session totals include cached input and output. The attachment is already part of
the input. Estimated cost uses $2 per million uncached input tokens, $0.20 per
million cached input tokens and $10 per million output tokens, the same fixed
rates as our earlier pilot. We used a subscription. Cache reuse can vary across
sessions and affect the estimate. No pay-as-you-go charges were measured.

This was one issue that guided development. The first exploratory pair was excluded.
The experiment compares the full focused prompt with direct prompting. It cannot
isolate the effect of the test examples, establish general savings, or guarantee
compatibility outside the selected cases.
