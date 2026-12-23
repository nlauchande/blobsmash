# Intent: 0012-talk-with-your-data

Status: draft
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-23

*Drafted by an agent from GitHub issue #16 and the owner's request of 2026-12-23 ("questions in
plain words, answered by a local model"). Not yet confirmed by the owner, who asked for it to be
built ahead of approval and reviewed as a draft PR.*

## Problem
Filter rows and Match answer questions for people who can turn a question into pickers. Many people
think in sentences: "sales over 10k in Lisbon last quarter", "how many customers per country?".
The usual way to ask like that is to upload the file to an AI service, which is what blobsmash
exists to avoid, and those services sometimes make up the number.

## Outcome
- On a new page, `ask.html`, someone opens a file, types a question and gets the answer.
- A small language model in the browser turns the question into a plan. It sees the question and the
  column names and types; common values only if the person ticks a box. It never sees rows and never
  writes the answer.
- The person sees the plan as a sentence and as pickers they can change, and nothing is worked out
  until they confirm. DuckDB works out the answer.
- The page can say it can't answer.
- Without a model the page says so and still works with the pickers.
- The model is an opt-in download with its size shown, kept across site updates, removable, and works
  offline afterwards. Nothing leaves the site's own origin.
- An eval set of 200 or more questions, with a held-out part, gives real numbers per model. The issue's
  bar for shipping a stock model is about 90%.

## Out of scope
- Fine-tuning (issue #16, steps 3 to 5). It is the owner's decision after seeing the numbers.
- Free SQL written by the model, charts, follow-up questions that build on the last one.
- A row on the home page (see the spec's open questions).

## Constraints
- `connect-src 'self'` stays. No CDN. No weights in the repository.
- GitHub Pages: no COOP/COEP headers (so one WebAssembly thread), 100 MB a file, about 1 GB a site.
- The existing tools keep their promise that no AI model is called.
