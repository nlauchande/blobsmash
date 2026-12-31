"""The scikit-learn side of the comparison: the same code runs natively and inside Pyodide."""
import time
import numpy as np, pandas as pd
from sklearn.compose import make_column_transformer, make_column_selector as selector
from sklearn.ensemble import (HistGradientBoostingClassifier, HistGradientBoostingRegressor,
                              RandomForestClassifier, RandomForestRegressor)
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, OrdinalEncoder, StandardScaler


def load(csv, spec):
    kinds = {c['name']: ('float64' if c['kind'] == 'number' else 'str') for c in spec['columns']}
    return pd.read_csv(csv, dtype=kinds, keep_default_na=False, na_values=[''])


def build(kind, task, text_columns):
    classify = task == 'classification'
    text, number = selector(dtype_exclude='number'), selector(dtype_include='number')
    if kind == 'hist-gbdt':  # scikit-learn's defaults, with its own category support
        prep = make_column_transformer(
            (OrdinalEncoder(handle_unknown='use_encoded_value', unknown_value=np.nan, max_categories=254), text),
            remainder='passthrough')
        cls = HistGradientBoostingClassifier if classify else HistGradientBoostingRegressor
        return make_pipeline(prep, cls(categorical_features=list(range(text_columns)), random_state=0))
    prep = make_column_transformer(
        (make_pipeline(SimpleImputer(strategy='constant', fill_value='blank'), OneHotEncoder(handle_unknown='ignore', min_frequency=3)), text),
        (make_pipeline(SimpleImputer(strategy='median', add_indicator=True), StandardScaler()), number))
    if kind == 'forest':
        return make_pipeline(prep, (RandomForestClassifier if classify else RandomForestRegressor)(random_state=0, n_jobs=1))
    return make_pipeline(prep, LogisticRegression(max_iter=1000) if classify else Ridge())


def run(csv, spec, split, kind):
    df = load(csv, spec)
    y, x = df[spec['target']], df.drop(columns=spec['target'])
    a, b = split['train'], split['test']
    started = time.perf_counter()
    m = build(kind, spec['task'], sum(1 for c in x if x[c].dtype.kind not in 'iuf'))
    m.fit(x.iloc[a], y.iloc[a])
    guess = m.predict(x.iloc[b])
    return {'seconds': time.perf_counter() - started, 'predictions': guess.tolist()}
