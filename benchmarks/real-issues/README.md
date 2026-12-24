# Benchmarks on ten real bugs

24 December 2026 · GPT-6 Sol · 30 fresh read-only sessions · 16,000-token attachment ceiling

For the subsequent single-issue experiment, see [10 paired Luxon trials with method focus](LUXON.md).

For the three-way follow-up, see [ten new Luxon rounds with a navigation guide](NAVIGATION.md).

## Did prepared context help the agent?

Budgeted excerpts and direct prompting each passed **8 of 10** issues on the first attempt.
Whole files passed **9 of 10**. Compared with direct prompting, budgeted sessions used
**11.6% fewer total tokens** and took **17.2% less time**. Estimated cost rose **13.1%**
as uncached input increased from 65,093 to 100,076 tokens.

Budgeted context used fewer tokens on 5/10 issues. Only 3/10 cost less at the assumed rates. Study the individual results before generalizing.

Each agent proposed a production edit. An independent runner applied the edit and ran focused tests. All ten pre-fix snapshots failed at least one check. All ten upstream fixes passed, covering 66 assertions. One trial per issue and approach gives a first look at performance. It cannot establish consistent savings.

## Overall results

| Approach | Issues passed | Bundles sent | Total tokens | Uncached input | Estimated USD | Mean seconds | Shell calls |
|---|---:|---:|---:|---:|---:|---:|---:|
| Direct prompt | 8/10 | 0 | 562,983 | 65,093 | $0.2867 | 20.1 | 26 |
| v0.3.0 whole files | 9/10 | 3 | 604,795 | 88,902 | $0.3364 | 19.1 | 24 |
| v0.5.0 budgeted excerpts | 8/10 | 6 | 497,686 | 100,076 | $0.3241 | 16.6 | 15 |

**Read the numbers carefully.** Total tokens include cached input and output. We estimated cost at $2 per million uncached input tokens, $0.20 per million cached input tokens and $10 per million output tokens. ChatGPT subscription sessions did not generate these individual bills. Time includes context preparation and excludes independent grading. Each shell call may read several files.

## Per-issue results

Cells show first-pass outcome and total session tokens. An asterisk means no attachment was sent because selection failed or exceeded the cap. Those sessions searched from the same prompt as direct.

| Repository and issue | Direct | Whole | Optimized | Optimized bundle |
|---|---:|---:|---:|---:|
| [date-fns/date-fns #3614](https://github.com/date-fns/date-fns/issues/3614) | Fail · 47,728 | Pass · 28,361 | Pass · 27,922 | 13,989 |
| [validatorjs/validator.js #2792](https://github.com/validatorjs/validator.js/issues/2792) | Pass · 47,312 | Pass · 14,896 | Fail · 14,602 | 653 |
| [npm/node-semver #226](https://github.com/npm/node-semver/issues/226) | Pass · 55,254 | Pass\* · 70,197 | Pass\* · 80,465 | no-matches |
| [moment/luxon #1068](https://github.com/moment/luxon/issues/1068) | Pass · 50,375 | Pass\* · 52,782 | Pass\* · 55,190 | required-over-budget |
| [axios/axios #10808](https://github.com/axios/axios/issues/10808) | Pass · 60,250 | Pass · 52,964 | Pass · 26,449 | 11,462 |
| [date-fns/date-fns #4148](https://github.com/date-fns/date-fns/issues/4148) | Pass · 55,794 | Pass\* · 72,065 | Pass · 27,858 | 13,823 |
| [validatorjs/validator.js #2218](https://github.com/validatorjs/validator.js/issues/2218) | Pass · 47,601 | Pass\* · 49,844 | Pass · 17,271 | 3,373 |
| [npm/node-semver #512](https://github.com/npm/node-semver/issues/512) | Pass · 52,143 | Pass\* · 53,635 | Pass\* · 52,982 | required-over-budget |
| [moment/luxon #1625](https://github.com/moment/luxon/issues/1625) | Fail · 85,034 | Fail\* · 85,590 | Fail\* · 86,943 | required-over-budget |
| [axios/axios #6546](https://github.com/axios/axios/issues/6546) | Pass · 61,492 | Pass\* · 124,461 | Pass · 108,004 | 12,603 |

## How results varied

Positive savings mean fewer tokens or lower estimated cost than direct. Each row compares the same subset of issues. Subgroups are descriptive and small.

| Comparison | Issues | Direct passes | Tool passes | Token savings | Cost savings |
|---|---:|---:|---:|---:|---:|
| whole · all | 10 | 8 | 9 | -7.4% | -17.3% |
| whole · bundle sent | 3 | 2 | 3 | +38.0% | -14.9% |
| whole · fallback | 7 | 6 | 6 | -24.7% | -18.4% |
| whole · both passed | 8 | 8 | 8 | -14.1% | -17.2% |
| optimized · all | 10 | 8 | 8 | +11.6% | -13.1% |
| optimized · bundle sent | 6 | 5 | 5 | +30.6% | -17.0% |
| optimized · fallback | 4 | 3 | 3 | -13.5% | -7.9% |
| optimized · both passed | 7 | 7 | 7 | +3.8% | -17.9% |

## How we tested

We ran Codex CLI 0.157.1 with low reasoning effort and Node 22.23.3. Each session
started from the same pre-fix snapshot for its issue. We rotated approach order.
The compiler received a short title. The agent received that title, the same
acceptance criteria and a request for a JSON edit. It had 240 seconds for local
read-only searches. We withheld the upstream patch and grading tests.

We capped the entire Markdown attachment at 16,000 o200k_base tokens. This cap
does not limit subsequent reads. Whole files used v0.3.0. Budgeted excerpts used
v0.5.0 with `--excerpts --budget 16000`. A refused or oversized bundle left the
session with just the direct prompt. We kept those trials in the totals. Outcomes
in those trials cannot be credited to supplied context.

Of ten tasks, whole files supplied three attachments and optimized context supplied six. Five optimized attachments contained a production file changed upstream. For Axios #6546 the 12,603-token bundle missed all three upstream runtime files. The two Luxon tasks each required over 75,000 tokens. The semver tasks produced no match or required 21,239 tokens. These observations concern the selected titles and cap.

A first-pass failure means the edit could not be applied exactly or failed at least one focused check. The optional replace-all sensitivity check below does not change the main score.

- 3614 · direct — ambiguous anchor · replace-all passed
- 2792 · optimized — ambiguous anchor · replace-all passed
- 1625 · direct — anchor absent
- 1625 · whole — anchor absent
- 1625 · optimized — anchor absent

## Scope and limitations

The ten issues cover targeted JS/TS bugs. The date-fns locale case was previously exercised during product development. The samples are not independent across repeated prompts, and model caches can survive between sessions. The agent could search but could not run tests or iterate after failures. These checks do not establish general model quality, issue-resolution rate or savings for a developer population.

## Did the new ranking find more relevant files?

We replayed the ten titles offline after [PR #72](https://github.com/iamYashSinha/ai-context-lint/pull/72)
at [c6b96b2](https://github.com/iamYashSinha/ai-context-lint/commit/c6b96b244e574cee228c98487936ea6d8ca11c0d).
A **hit** means the exported bundle included at least one production file changed by the upstream fix.
Each column counts tasks out of ten.

| Markdown limit | v0.5.0 fits | New fits | v0.5.0 hits | New hits |
|---|---:|---:|---:|---:|
| 4,000 | 2 | 2 | 2 | 2 |
| 8,000 | 3 | 4 | 3 | 4 |
| 16,000 | 6 | 8 | 5 | 8 |

For Axios #6546 the new 13,051-token bundle included `buildURL.js`, one of three changed files.
Both node-semver cases fit at 16,000. Both Luxon cases still required over 75,000 tokens.
With two more bundles returned, total attached Markdown grew from 55,903 to 74,432 tokens.

These issues guided development. A matching file may omit the relevant lines, and a valid fix
could touch another file. We ran no new model sessions for this replay, so the change from
5 to 8 hits says nothing about how many additional fixes would pass.

## Check the numbers

- [Task prompts and pinned revisions](tasks.json) identify the historical snapshots and upstream fixes.
- [30 sessions](scores.csv) record order, outcome, timing, shell calls and usage. Group by `arm` and sum `tokens` and `usd`. Total tokens equal input plus output. Cached input is included in input. The `optimized` arm used v0.5.0.
- [Control checks](controls.txt) list the issue number and the pre-fix and upstream results in order. Each digit represents one check, with 1 for pass and 0 for fail.
- [60 offline results](retrieval.csv) cover two versions and three limits. Filter by version and limit, then count nonempty `included` cells for hits. The `expected` column lists upstream production files. The `used` column measures the Markdown bundle alone.

## Focused method replay

We tried the experimental `--focus-method` option on the two existing task titles
that name a class method. We kept the [pre-fix snapshots and titles](tasks.json)
and the 16,000-token limit. These are complete Markdown token counts, including
headings, code fences and warnings. This offline comparison measures the original trace before optional test examples.

| Issue | Standard excerpts required | Focused trace | Call sites skipped |
|---|---:|---:|---:|
| [Luxon #1625](https://github.com/moment/luxon/issues/1625) | 75,615 (refused) | 11,115 | 197 |
| [node-semver #226](https://github.com/npm/node-semver/issues/226) | 5,583 | 1,482 | 15 |

Luxon accepted `18:30 AM` as a 12-hour time. The normal export kept 23 files
together because namespace imports reached the entire selection. It exported zero
source at 16,000. We raised the limit to 99,999 separately to recount the full export.

The original focused trace included 68 excerpts from 12 files. From `DateTime.fromFormat`,
it followed `parseFromTokens`, `explainFromTokens`, `TokenParser.explainFromTokens`
and finally `dateTimeFromMatches`. It retained the pre-fix hour conversion and
the code that returns the parsing result, both changed by the [upstream patch](https://github.com/moment/luxon/commit/aeb07e37399b3d5ecbbb11b484ea844a6caf50c0).
It left out unrelated formatting methods. Of the 197 skipped calls, 92 reached
the four-call boundary and 105 had no unique supported local implementation.

For node-semver the trace included the edited `inc` branch and the comparison
helper. It omitted the file-level setup near where the upstream patch added a
new helper. These traces are partial reading aids. They do not establish agent
accuracy, cost savings or coverage on unseen tasks.

To repeat from a built CLI checkout, point the command at the pinned Luxon
snapshot. Run it again with `--focus-method` and a different output filename.
Use the matching title and base revision in `tasks.json` for node-semver.

```bash
node dist/cli.js /path/to/luxon --task "Fix DateTime.fromFormat accepting invalid 12-hour values" --excerpts --budget 16000 --json --output standard.md
node dist/cli.js /path/to/luxon --task "Fix DateTime.fromFormat accepting invalid 12-hour values" --excerpts --budget 16000 --focus-method --json --output focused.md
```

### Check compatibility before counting a success

Our first pair passed the seven original checks in both sessions. The focused
edit also rejected times such as `13:30` in `h:mm` without AM or PM. Upstream
preserves that case. We added [a separate grader](check-luxon.mjs) that compares
validity, hours and minutes for 150 inputs with and without a meridiem. Run it
with Node 22+ against isolated, reviewed checkouts. It imports their JS directly.
Use the fixed revision for Luxon #1625 in [tasks.json](tasks.json) as the reference.

```bash
node benchmarks/real-issues/check-luxon.mjs /path/to/candidate /path/to/fixed
```

The pre-fix checkout should score 4/7 and 102/150. The fixed checkout should
score 7/7 and 150/150. Any mismatch exits with status 1. Keep these checks and
the upstream checkout outside the agent workspace.
