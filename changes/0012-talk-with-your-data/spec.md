# Spec: 0012-talk-with-your-data

Status: draft
Risk: routine

*Drafted by an agent and built ahead of approval at the owner's request. Page: `ask.html`.*

## Behaviour

1. Someone opens a CSV, Excel or Parquet file, the same way as on Filter rows. It stays on their device.
2. The pickers work straight away, with no model: what to show (rows, or a count, total, average,
   lowest or highest), per which columns, which conditions, what order, how many.
3. To type questions they need a model. The page offers the ones this site hosts, each with its size on
   the button, or takes a `.gguf` file from disk. If the site hosts none, it says so.
4. They type a question and press Ask. The model gets the question and the column names and types. If
   "Let the model see a few common values" is ticked (off by default), it also gets some values.
5. The model writes one line of JSON. A grammar built for this file and this question limits it to the
   file's columns, the operations each column can do, and the dates, numbers and words in the question.
   Our code then checks the line again from scratch. If it can't be read, or leaves something out, the
   model is asked once more. After that the page says "I didn't get that".
   Some things our code settles without the model, because a small model gets them wrong:
   - dates, and which comparison goes with a number or date ("over 50" is only ever `>`);
   - "not" and "except": only the values said right after them are left out;
   - "per city", "by month", "top 5": what to group by, and how many to show;
   - a value or period the model skipped, when it can only mean one thing. The page says it added it;
   - questions no plan can answer ("why", "predict", "delete", percentages, rates), which are turned
     down at once.
6. The page shows what it understood as a sentence, and as the same pickers, which can be changed. It
   lists anything in the question the plan makes no use of, and any value it corrected.
7. On "Show the answer", our code turns the plan into SQL and DuckDB works it out. The answer can be
   saved as CSV or Excel.

The model never sees rows and never writes the answer. A model can still choose the wrong plan, which
is why step 6 comes before step 7.

**One thing to know about step 5.** Our code, not the model, looks up the question's own words in the
file, so that "lisbon" is offered for the city column and not for the status column. That can show the
model which column holds a word the person typed. It never shows it a value they didn't type.

## Edge cases

| Situation | What happens |
|---|---|
| Relative dates ("last quarter", "past 30 days") | Worked out by code from the device's date; the dates are shown |
| `3/4/2026` | Read day first, and flagged as readable two ways |
| Misspelt value ("lisbn"), other accents or case | Matched to the file's value, and said so |
| Value that isn't in the file | Kept, with "No row has …" |
| Question the file can't answer | The model can reply "cannot"; the page says so and leaves the pickers |
| No WebGPU, or it fails | One CPU thread. Slower |
| Download interrupted | Carries on from the last finished part |
| Damaged part, or a wrong file from disk | Refused, with the reason |
| New version of the site | The model stays: its cache is not one `src/sw.ts` clears |
| Offline | Works once the page and the model have been used online |
| First question after loading, on a processor | Slow, about a minute here with the smaller model: it reads the instructions first. Later ones are quicker |

Not supported: conditions on a group's result ("cities with more than 10 orders"), sums across columns
("price times quantity"), several files, follow-up questions.

## Runtime

Checked on 2026-12-23 from the published packages.

| | wllama 4.1.0 | Transformers.js 4.3.2 | WebLLM 0.2.89 |
|---|---|---|---|
| Licence | MIT | Apache-2.0 | Apache-2.0 |
| Without WebGPU | Yes, CPU | Yes, CPU | No |
| Output held to a grammar | Yes, any grammar | Not built in | Yes |
| Without COOP/COEP headers | Yes, one thread | Yes, one thread | Needs WebGPU |
| Download | 10.1 MB wasm (3.0 MB gzip) | onnxruntime-web | Library compiled per model |

**wllama**, because it is the only one with both a CPU fallback and a grammar per question. It is pinned
exactly. Its fallback build for older browsers comes from a CDN by default; the page turns that off.

## Models

Both are Apache-2.0, checked in each publisher's `LICENSE`, pinned by revision and by SHA-256 per part.
Weights are not in the repository. `npm run model -- <id>` puts one in `public/models/` (git-ignored)
in parts of 94.4 MB.

| Model | Size | Fits a 1 GB Pages site |
|---|---|---|
| Qwen3.5 0.8B, Q4_K_M | 532,517,120 bytes | Yes |
| Qwen2.5-Coder 1.5B Instruct, Q4_K_M | 1,117,320,768 bytes | No |

## Eval

`tests/ask-eval/`: 251 questions over 20 invented tables, 125 for development (`dev.ts`) and 126 held
out (`held-out.ts`). Each expected plan is run in DuckDB and the rows are compared. The questions and
tables are **synthetic and by the same author as the code**, so they show how this does on questions its
author can think of, not on real people's.

**Results.** To be filled in from the final run.

**Tuning on the development questions.** The model saw them in four rounds (v1, v3, v4, v5; v2 was
started and killed before it gave results). Code and prompt changed after v1, v3 and v4, each time from
a partial run of the development set. Before v5 the grammar's options for all 125 development questions
were also read through by eye. v5 is what ships, apart from styling. The held-out questions played no
part in any of this.

**History of the held-out file.** It was first written before any model ran. It was edited once
afterwards, when models had run on part of `dev.ts` and none had run on `held-out.ts`. The reason was
that some expected answers were empty, so a wrong plan could have passed. Two of its 126 questions
changed their expected answer: "cancelled flights yesterday" became "cancelled flights last week", and
"delivered last week" lost one of its two accepted plans. The data behind others changed too: more
flights are cancelled (6% to 25%), kWh became whole numbers so that zero occurs, and every table has
1200 rows, not 400.

## Acceptance tests

In `tests/acceptance/0012-talk-with-your-data/`.

| # | Given / when / then | Test |
|---|---|---|
| 1 | A question with a date in words gives the right first and last day | `dates.test.ts` |
| 2 | A plan gives the right rows for hand-written data | `plan.test.ts` |
| 3 | An unknown column, or an operation a column can't do, is refused | `plan.test.ts` |
| 4 | The model is told no value from the file unless allowed | `wire.test.ts` |
| 5 | The model can only write this file's columns and the question's own values | `wire.test.ts` |
| 6 | A bad reply is rejected, asked again once, then given up on | `wire.test.ts` |
| 7 | A date, number or value the plan leaves out is pointed out | `wire.test.ts` |
| 8 | A misspelt value is matched to the file's, and said so | `wire.test.ts` |
| 9 | The page is built and loads the runtime only on demand, never from a CDN | `pages.test.ts` |
| 10 | Weights are pinned, open, in parts under 100 MB, and git-ignored | `pages.test.ts` |
| 11 | Weights and the runtime's wasm are not in the precache | `pages.test.ts` |
| 12 | A new version of the site doesn't clear the model | `pages.test.ts` |

The real model in a real browser is checked by `evidence/e2e.mjs`, which is not part of CI.

## Open questions

1. **Where do the weights live?** (a) On Pages: Qwen3.5 0.8B adds 533 MB to a site that may hold about
   1 GB, and `deploy.yml` would have to fetch it. (b) On another origin: any size, but `connect-src`
   must name it, which is higher risk and weakens the promise. (c) Bring your own file: nothing to host,
   but few people will. Recommendation: ship with (c) and decide on (a) after the eval. Avoid (b).
2. **A row on the home page.** The tests of 0006 and 0007 ask for exactly three links, so this page is
   reachable by address only. Recommendation: add the row when the owner is happy with the numbers.
3. **Safari and Firefox.** wllama's main build needs newer WebAssembly features than some browsers
   have. The compat build (16.8 MB unpacked) isn't included. Recommendation: test first, then decide.
4. **If the score is under about 90%,** issue #16 suggests fine-tuning. Recommendation: decide from the
   held-out numbers.
5. **Looking up the question's words in the file** (see Behaviour). Recommendation: keep it; the page
   should say so.
