"""One process, one engine, one dataset: loads it, then runs every question twice, in order.

    python bench/engines/run.py pandas|polars|duckdb groupby|join <rows> <folder>

The code for each question is the reference's own, read from reference.json. Loading follows the
reference too, except DuckDB, which loads the way Blobsmash does (see README.md). Prints one JSON
object per line. With FINGERPRINTS set (one SQL query per question, from fingerprint.ts) it runs
each question once and also fingerprints the answer; bench/run.ts --verify does that.
"""

import gc
import json
import os
import sys
import tempfile
import timeit
from pathlib import Path

engine, task, rows, folder = sys.argv[1:5]
fingerprints = json.loads(os.environ.get("FINGERPRINTS", "null"))
rows = int(float(rows))
questions = json.loads((Path(__file__).parent.parent / "reference.json").read_text())["questions"][task]


def sci(n):
    return f"{n:.0e}".replace("+0", "")


def file(name):
    return os.path.join(folder, name + ".csv")


if task == "groupby":
    tables = {"x": file(f"G1_{sci(rows)}_1e2_0_0")}
else:
    right = {"small": max(rows // 10**6, 10), "medium": rows // 10**3, "big": rows}
    tables = {"x": file(f"J1_{sci(rows)}_NA_0_0")}
    tables |= {t: file(f"J1_{sci(rows)}_{sci(n)}_0_0") for t, n in right.items()}


def say(**line):
    print(json.dumps(line), flush=True)


def as_arrow(ans):
    if engine == "polars":
        return ans.to_arrow()
    import pyarrow as pa

    return pa.table({f"c{i}": pa.array(ans.iloc[:, i]) for i in range(ans.shape[1])})


t0 = timeit.default_timer()

if engine == "pandas":
    import pandas as pd

    version = pd.__version__
    threads = None  # pandas has no such setting
    x = None
    if task == "groupby":
        x = pd.read_csv(tables["x"], engine="pyarrow")
        for c in ("id1", "id2", "id3"):
            x[c] = x[c].astype("category")
    else:
        frames = {}
        for name, path in tables.items():
            frames[name] = df = pd.read_csv(path, engine="pyarrow", dtype_backend="pyarrow")
            for c in ("id4", "id5", "id6"):
                if c in df:
                    df[c] = df[c].astype("category")
        x, small, medium, big = (frames[t] for t in ("x", "small", "medium", "big"))
        del frames, df
    in_rows = len(x.index)

elif engine == "polars":
    import polars as pl
    from polars import col

    version = pl.__version__
    threads = pl.thread_pool_size()
    spill = tempfile.TemporaryDirectory(dir=folder)
    if task == "groupby":
        ints = {c: pl.Int32 for c in ("id4", "id5", "id6", "v1", "v2")}
        (
            pl.scan_csv(tables["x"], schema_overrides={**ints, "v3": pl.Float64})
            .with_columns(pl.col(["id1", "id2", "id3"]).cast(pl.Categorical))
            .sink_ipc(f"{spill.name}/x.ipc", compression="uncompressed")
        )
        x = pl.scan_ipc(f"{spill.name}/x.ipc")
    else:
        columns = {"x": 3, "small": 1, "medium": 2, "big": 3}
        for name, path in tables.items():
            ids = {f"id{i + 1}": pl.Int32 for i in range(columns[name])}
            value = {"v1" if name == "x" else "v2": pl.Float32}
            (
                pl.scan_csv(path, schema_overrides={**ids, **value})
                .with_columns(pl.col([f"id{i + 4}" for i in range(columns[name])]).cast(pl.Categorical))
                .sink_ipc(f"{spill.name}/{name}.ipc", compression="uncompressed")
            )
        x, small, medium, big = (pl.scan_ipc(f"{spill.name}/{t}.ipc") for t in ("x", "small", "medium", "big"))
    in_rows = x.select(pl.len()).collect(engine="streaming").item()

else:
    import duckdb

    version = duckdb.__version__
    con = duckdb.connect(":memory:")
    con.execute("SET enable_progress_bar = false")
    if os.environ.get("BENCH_THREADS"):
        con.execute(f"SET threads = {int(os.environ['BENCH_THREADS'])}")
    threads = con.execute("SELECT current_setting('threads')").fetchone()[0]
    for name, path in tables.items():  # the statement in Engine.open(), src/filter/engine.ts
        con.execute(f"CREATE TABLE {name} AS SELECT * FROM read_csv('{path}', sample_size = 100000)")
    in_rows = con.execute("SELECT count(*) FROM x").fetchone()[0]

say(event="loaded", seconds=timeit.default_timer() - t0, version=version, threads=threads, in_rows=in_rows)

for n, q in enumerate(questions):
    if engine != "duckdb":
        code = compile("\n".join(q[engine]), q["question"], "exec")
        check = compile(q[engine + "_check"], q["question"], "eval")
    for run in (1,) if fingerprints else (1, 2):
        ans = None
        gc.collect()
        t = timeit.default_timer()
        if engine == "duckdb":
            con.execute(q["sql"])
            nr = con.execute("SELECT count(*) AS cnt FROM ans").fetchone()[0]
            nc = len(con.execute("SELECT * FROM ans LIMIT 0").description)
        else:
            exec(code)
            nr, nc = ans.shape
        seconds = timeit.default_timer() - t
        values = con.execute(q["check_sql"]).fetchone() if engine == "duckdb" else eval(check)
        line = dict(question=q["question"], run=run, seconds=seconds, out_rows=nr, out_cols=nc)
        line["check"] = [float(v) for v in values]
        if fingerprints:
            if engine != "duckdb":
                import duckdb

                con = duckdb.connect()
                con.register("ans", as_arrow(ans))
            line["fingerprint"] = [float(v) for v in con.execute(fingerprints[n]).fetchone()]
        say(event="answer", **line)
        if engine == "duckdb":
            con.execute("DROP TABLE ans")
