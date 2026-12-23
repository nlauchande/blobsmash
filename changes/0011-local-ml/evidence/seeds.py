"""Repeats the comparison over many splits, so one lucky split can't decide it.

    python -I seeds.py <data> <folder holding own-<seed>/ and native-<seed>/> <seed> <seed> ...
"""
import json, os, sys
import numpy as np, pandas as pd
from sklearn.metrics import accuracy_score, r2_score

data, runs, seeds = sys.argv[1], sys.argv[2], sys.argv[3:]
print('| Dataset | Metric | Splits | blobsmash mean | sklearn HGB mean | Mean difference (± sd) | blobsmash ahead or level |')
print('|---|---|---|---|---|---|---|')
for name, spec in json.load(open(f'{data}/specs.json')).items():
    if not os.path.exists(f'{runs}/own-{seeds[0]}/{name}.json'):
        continue
    classify = spec['task'] == 'classification'
    y = pd.read_csv(f'{data}/{name}.csv', usecols=[spec['target']], dtype=str if classify else float)[spec['target']]
    score, a, b = (accuracy_score if classify else r2_score), [], []
    for s in seeds:
        mine = json.load(open(f'{runs}/own-{s}/{name}.json'))
        real = y.iloc[mine['test']]
        a.append(score(real, mine['predictions']))
        b.append(score(real, json.load(open(f'{runs}/native-{s}/{name}.json'))['hist-gbdt']['predictions']))
    d = np.array(a) - np.array(b)
    print(f"| {name} | {'Accuracy' if classify else 'R²'} | {len(seeds)} | {np.mean(a):.3f} | {np.mean(b):.3f} | {d.mean():+.3f} ± {d.std(ddof=1):.3f} | {(d >= 0).sum()} of {len(seeds)} |")
