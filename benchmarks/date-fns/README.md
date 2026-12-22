# Can the compiler find the rule behind date-fns #4148?

[Issue #4148](https://github.com/date-fns/date-fns/issues/4148) reports that Austrian German “16. Jänner” parses as an invalid date. The [upstream fix](https://github.com/date-fns/date-fns/pull/4179) changed the shared German month matcher. We use the [parent of that fix](https://github.com/date-fns/date-fns/tree/3d4ca4bbd142e1b9a967cd599e55cb143eab11a3) for both inputs. No file paths from the solution go into either query.

## Retrieval regression · 22 December 2026

On the same 1,565-file graph, both prompts now find the Austrian entry and the actual January rule. Token estimates include Markdown and explanations.

| Input | Files before → after | Bundle tokens before → after | Month rule before → after |
|---|---:|---:|---|
| Original title | 0 → 14 | 35 → 14,537 | Missing → present |
| Longer reproduction | 98 → 21 | 110,033 → 18,471 | Missing → present |

The baseline is the 0.4.0 compiler on commit 7b83296. The 35-token bundle only said that no files matched. The new title bundle is larger because it contains source. The longer description now uses 83.2% fewer estimated tokens. Both new bundles use whole-file fallback because of a wildcard export in the dependency graph.

Previously ASCII matching turned “Jänner” into “nner”, and splitting deAT discarded both short words. The highest score for the title was 7, below the threshold of 10. Now “locale” and “deAT” each contribute five directory points to the Austrian entry. Its imports lead to the shared matcher. Capping source matches at four points keeps one broad directory match plus incidental prose below ten. This can also exclude files that only have weak text evidence.

## Run without a model

The standard test suite runs a small offline reproduction using synthetic modules, including a second identifier and a noisy decoy. For the full replay, from the project root with Node 22.23.3 and dependencies installed, use a fresh temporary directory.

~~~sh
npm run build
fixture=$(mktemp -d)
curl -fsSL https://codeload.github.com/date-fns/date-fns/tar.gz/3d4ca4bbd142e1b9a967cd599e55cb143eab11a3 -o "$fixture/source.tgz"
tar -xzf "$fixture/source.tgz" -C "$fixture" --strip-components=1
node benchmarks/date-fns/check.mjs "$fixture"
node benchmarks/date-fns/verify.mjs "$fixture"
~~~

[The check](check.mjs) exercises the built CLI and compares the original matcher line to both JSON excerpts and emitted Markdown. The title must stay within 16 files and 16,000 tokens, the description within 24 files and 21,000 tokens. These regression limits allow some headroom over the measured outputs. They do not restrict the CLI. The optional verifier executes the pinned date-fns source in a temporary directory and accepts only the reviewed edit. No date-fns installation or model call is needed.

## Separate model experiment

One fresh pair per compiler version, direct first. GPT-6 Sol, low reasoning, Codex CLI 0.157.1, Node 22.23.3. Both sessions could read the same pre-fix repository with no Git history or project MCP configuration. The second got the title bundle appended to the [same task](task.txt). The longer query was only tested offline. All four proposals passed the same nine external checks. The original code failed three. These were targeted checks, not the entire upstream suite.

| Session | Total tokens | Uncached input | Commands | Seconds | Estimated API USD |
|---|---:|---:|---:|---:|---:|
| Earlier direct | 75,248 | 9,965 | 3 | 18.187 | 0.0364852 |
| Earlier empty bundle | 62,622 | 6,067 | 3 | 18.135 | 0.0269044 |
| Fresh direct | 74,911 | 9,144 | 3 | 19.843 | 0.0352536 |
| Fresh corrected bundle | 57,324 | 16,754 | 1 | 17.006 | 0.0450716 |

In the fresh pair the prepared session used 23.5% fewer total tokens but cost an estimated 27.8% more. It had 7,610 more uncached input tokens. Time includes preparation and excludes the external checks. Search choices, prior model familiarity and cache reuse can all affect a single pair. This issue guided the fix, so use other issues to measure generalization.

[Recorded usage](usage.json) includes the commands and proposals. Standard [GPT-6 Sol rates](https://developers.openai.com/api/docs/models/gpt-6-sol) per million were $2 uncached input, $0.20 cached input and $10 output. Cached counts are included in input. No cache writes were reported. Plan usage does not give an actual per-session bill.
