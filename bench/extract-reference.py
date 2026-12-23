"""Writes reference.json: the questions, each engine's own code for them, and the published
answers, copied by script from a checkout of github.com/duckdblabs/db-benchmark (MPL-2.0).

    git clone https://github.com/duckdblabs/db-benchmark
    python bench/extract-reference.py db-benchmark > bench/reference.json
"""

import csv
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

repo = Path(sys.argv[1])
commit = subprocess.check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip()
files, questions = {}, {}


def read(name):
    raw = (repo / name).read_bytes()
    files[name] = hashlib.sha256(raw).hexdigest()
    return raw.decode()


def once(found, where):
    """Every question is written out twice in the reference; keep one copy, if they agree."""
    half = len(found) // 2
    if not half or found[:half] != found[half:]:
        raise SystemExit(f"{where}: the two runs differ: {found}")
    return found[:half]


for task in ("groupby", "join"):
    asked = {}
    for engine in ("duckdb", "pandas", "polars"):
        script = f"{engine}/{task}-{engine}.py"
        for part in re.split(r"\nquestion = ", read(script))[1:]:
            name = re.match(r'"([^"]+)"', part)[1]
            q = asked.setdefault(name, {})
            where = f"{script}, {name}"
            if engine == "duckdb":
                create = re.findall(r'con\.execute\("(CREATE %s TABLE ans AS .*?)" % table_type\)', part)
                check = re.findall(r'chk = con\.execute\("(.*?)"\)', part)
                q["sql"] = once(create, where)[0].replace("%s", "TEMP")
                q["check_sql"] = once(check, where)[0]
            else:
                q[engine] = once(re.findall(r"^(ans(?: = |\.reset).*)$", part, re.M), where)
                q[engine + "_check"] = once(re.findall(r"^chk = (.*)$", part, re.M), where)[0]
    questions[task] = [{"question": k, **v} for k, v in asked.items()]
for script in ("_data/groupby-datagen.R", "_data/join-datagen.R"):
    read(script)

with open(repo / "time.csv") as f:
    for r in csv.DictReader(f):
        if (r["data"], r["solution"], r["machine_type"], r["run"]) in (
            ("G1_1e7_1e2_0_0", "duckdb", "c6id.4xlarge", "1"),
            ("J1_1e7_NA_0_0", "duckdb", "c6id.4xlarge", "1"),
        ):
            for q in questions[r["task"]]:
                if q["question"] == r["question"]:
                    q["published_1e7"] = {"rows": int(r["out_rows"]), "check": [float(x) for x in r["chk"].split(";")]}

json.dump(
    {
        "source": "https://github.com/duckdblabs/db-benchmark",
        "commit": commit,
        "license": "MPL-2.0",
        "files": files,
        "questions": questions,
    },
    sys.stdout,
    indent=2,
)
print()
