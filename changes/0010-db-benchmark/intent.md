# Intent: 0010-db-benchmark

Status: draft
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-23

Drafted by an agent from the owner's request: "Benchmark (new bench folder): H2O.ai
db-benchmark groupby and join, Blobsmash in the browser against pandas and Polars on the same
machine. Real measured numbers only."

## Problem
Blobsmash runs a query engine in a browser tab, on one thread and inside a memory cap. Nobody
has measured what that costs next to the tools people would otherwise use, so neither the owner
nor a visitor can say how fast it is without guessing.

## Outcome
- A `bench/` folder that anyone can run to get the ten groupby and five join questions of the
  H2O.ai db-benchmark timed in Blobsmash's engine in a browser, in pandas and in Polars, on one
  machine.
- A results page whose every number comes from a committed file of raw runs, including the
  questions Blobsmash loses or cannot finish.
- A sceptical reader can see where the method differs from the reference benchmark.

## Out of scope
- A groupby screen in Blobsmash. This measures the engine, not a feature people can click.
- Making Blobsmash faster, or changing anything on the site.
- The 1e8 and 1e9 sizes, missing values, sorted data, and engines other than the ones above
  (native DuckDB is added only to separate the cost of the browser from the cost of the engine).
- Running benchmarks in CI.

## Constraints
- The site's build, its dependencies and its Content-Security-Policy don't change.
- No generated data, browsers or Python packages in the repo.
