# Benchmark

The groupby and join questions of the H2O.ai
[db-benchmark](https://github.com/duckdblabs/db-benchmark) (the fork DuckDB Labs maintains), asked
of Blobsmash's query engine in a browser, and of pandas, Polars and native DuckDB on the same
machine. Results: **[RESULTS.md](RESULTS.md)**.

Blobsmash has no groupby screen, so this measures its engine (`src/filter/engine.ts`), not a
feature. Nothing here is part of the site, and no package here is one of the site's.

## Run it

You need Linux with about 16 GB of memory, 5 GB of disk, Node 22.18 or later, Python 3.13, and to
be root (the runner uses a cgroup v1 `cpuacct` group to tell its own CPU time from other programs').
Playwright is used from a global install:

```bash
npm ci
npm install -g playwright@1.63.0 && playwright install chromium
export NODE_PATH="$(npm root -g)"
python3 -m venv /tmp/bench/venv && /tmp/bench/venv/bin/pip install -r bench/requirements.txt

# About 1.6 GB of CSV files, always the same ones
for rows in 1e6 1e7; do for task in groupby join; do
  node bench/generate.ts $task $rows /tmp/bench/data
done; done

npx vite build -c bench/vite.config.ts              # the page that drives the engine
rm -f bench/results/*.jsonl                         # runs are added to what is there
node bench/run.ts --machine > bench/results/machine.json
node bench/run.ts --data /tmp/bench/data --python /tmp/bench/venv/bin/python
node bench/run.ts --data /tmp/bench/data --python /tmp/bench/venv/bin/python --verify
node bench/report.ts                                # writes RESULTS.md and the charts
```

Leave the machine alone meanwhile: a run waits until other programs are quiet, and is thrown out
and made again if they weren't. `--rows 1e6 --repeats 1` is a quick try. The options are at the
top of `run.ts`.

## What is here

| File | What it does |
|---|---|
| `reference.json` | The questions, the code for each engine and the published answers, copied from the reference by `extract-reference.py` |
| `generate.ts`, `rng.ts` | The reference's data generators, ported from R with R's own random numbers |
| `web/`, `vite.config.ts` | A bare page around Blobsmash's `Engine` class |
| `engines/blobsmash.ts` | Drives that page in Chromium |
| `engines/run.py` | pandas, Polars and native DuckDB |
| `run.ts` | Makes the runs: the order, waiting for quiet, measuring noise, time limits |
| `exclusions.ts`, `results/exclusions.json` | Leaves out runs made while the machine is known to have been busy, by the clock. Empty its `windows` for a fresh set of runs |
| `fingerprint.ts` | A stricter check that the engines' answers are the same |
| `report.ts`, `chart.ts` | Write `RESULTS.md` and the charts from the raw runs |
| `results/runs.jsonl` | Every run, one per line, discarded ones too |

`reference.json` and `generate.ts` come from db-benchmark, which is under the
[MPL 2.0](https://mozilla.org/MPL/2.0/), and stay under it. The rest is MIT, like Blobsmash.
