"""Scores every engine's held-out predictions with scikit-learn's own metrics, on one split.

    python -I compare.py <data> <own> <native> <pyodide> <mljs>
"""
import json, os, sys
import pandas as pd
from sklearn.metrics import accuracy_score, f1_score, mean_absolute_error, r2_score

data, own, native, pyodide, mljs = sys.argv[1:6]
read = lambda folder, name: json.load(open(f'{folder}/{name}.json')) if os.path.exists(f'{folder}/{name}.json') else {}
names = {'blobsmash': 'own', 'hist-gbdt': 'sklearn HGB', 'forest': 'sklearn forest', 'linear': 'sklearn linear'}
print('| Dataset | Rows | Metric | Baseline | **blobsmash** | sklearn HGB | sklearn forest | sklearn linear | Pyodide HGB | ml.js forest |')
print('|---|---|---|---|---|---|---|---|---|---|')
times = []
for name, spec in json.load(open(f'{data}/specs.json')).items():
    y = pd.read_csv(f'{data}/{name}.csv', usecols=[spec['target']], dtype=str if spec['task'] == 'classification' else float)[spec['target']]
    mine = read(own, name)
    real, trained = y.iloc[mine['test']], y.iloc[mine['train']]
    n, p, m = read(native, name), read(pyodide, name), read(mljs, name)
    runs = [mine, n.get('hist-gbdt'), n.get('forest'), n.get('linear'), p.get('hist-gbdt'), m.get('mljs-forest')]
    if spec['task'] == 'classification':
        base = [trained.mode()[0]] * len(real)
        metrics = [('Accuracy', accuracy_score, '.3f'), ('Macro F1', lambda a, b: f1_score(a, b, average='macro', zero_division=0), '.3f')]
        # The page's own numbers must be these numbers.
        assert abs(mine['report']['accuracy'] - accuracy_score(real, mine['predictions'])) < 1e-9, name
        assert abs(mine['report']['f1'] - metrics[1][1](real, mine['predictions'])) < 1e-9, name
    else:
        base = [trained.median()] * len(real)
        big = real.median() > 100
        metrics = [('R²', r2_score, '.3f'), ('MAE', mean_absolute_error, ',.0f' if big else '.3f')]
        assert abs(mine['report']['r2'] - r2_score(real, mine['predictions'])) < 1e-9, name
        assert abs(mine['report']['mae'] / mean_absolute_error(real, mine['predictions']) - 1) < 1e-9, name
    for i, (label, score, fmt) in enumerate(metrics):
        cells = [format(score(real, base), fmt)] + [format(score(real, r['predictions']), fmt) if r else 'stopped / not run' for r in runs]
        print(f'| {name if i == 0 else ""} | {len(y) if i == 0 else ""} | {label} | ' + ' | '.join(cells) + ' |')
    times.append(f'| {name} | {len(y)} | ' + ' | '.join(f"{r['seconds']:.1f}" if r else 'stopped / not run' for r in runs) + ' |')
print('\n| Seconds | Rows | blobsmash (compares 2 to 5 models, then trains) | sklearn HGB | sklearn forest | sklearn linear | Pyodide HGB | ml.js forest |')
print('|---|---|---|---|---|---|---|---|')
print('\n'.join(times))
