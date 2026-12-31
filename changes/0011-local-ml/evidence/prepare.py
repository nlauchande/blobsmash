"""Downloads the public datasets of the engine comparison and writes them in one plain form.

    python -I prepare.py <out folder>

Needs pandas and scikit-learn. Writes <name>.csv (target first) and specs.json.
"""
import json, sys
from sklearn.datasets import fetch_california_housing, fetch_openml

# OpenML id, target, task, columns left out (identifiers, free text, or known only afterwards)
SETS = {
    'titanic': (40945, 'survived', 'classification', ['name', 'ticket', 'cabin', 'boat', 'body', 'home.dest']),
    'credit-g': (31, 'class', 'classification', []),
    'wine-quality-red': (40691, 'class', 'classification', []),
    'telco-churn': (42178, 'Churn', 'classification', []),
    'bank-marketing': (1461, 'Class', 'classification', []),
    'adult': (1590, 'class', 'classification', []),
    'house-prices': (42165, 'SalePrice', 'regression', ['Id']),
    'bike-sharing': (42712, 'count', 'regression', []),
    'california-housing': (None, 'MedHouseVal', 'regression', []),
    'diamonds': (42225, 'price', 'regression', []),
}

out, specs = sys.argv[1], {}
for name, (openml, target, task, drop) in SETS.items():
    df = (fetch_openml(data_id=openml, as_frame=True, parser='pandas') if openml else fetch_california_housing(as_frame=True)).frame
    df = df.drop(columns=drop)
    if name == 'telco-churn':  # blanks make this one text in the source
        df['TotalCharges'] = df['TotalCharges'].astype(str).str.strip('\' ').replace('', None).astype(float)
    df = df[[target] + [c for c in df if c != target]]
    columns = []
    for c in df:
        number = df[c].dtype.kind in 'iuf' and not (c == target and task == 'classification')
        if not number:
            df[c] = df[c].astype(object).where(df[c].notna(), None)
        columns.append({'name': c, 'kind': 'number' if number else 'category'})
    df.to_csv(f'{out}/{name}.csv', index=False)
    specs[name] = {'target': target, 'task': task, 'columns': columns}
    print(name, df.shape, flush=True)
json.dump(specs, open(f'{out}/specs.json', 'w'))
