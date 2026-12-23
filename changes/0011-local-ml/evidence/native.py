"""scikit-learn in native Python, on the split blobsmash made.

    python -I native.py <data> <own results> <out>
"""
import importlib.util, json, os, pathlib, sys

# -I keeps the working folder off the import path, so name the one module we want.
path = pathlib.Path(__file__).with_name('sklearn_models.py')
module_spec = importlib.util.spec_from_file_location('sklearn_models', path)
sklearn_models = importlib.util.module_from_spec(module_spec)
module_spec.loader.exec_module(sklearn_models)

data, own, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
for name, spec in json.load(open(f'{data}/specs.json')).items():
    split = json.load(open(f'{own}/{name}.json'))
    r = {k: sklearn_models.run(f'{data}/{name}.csv', spec, split, k) for k in ('hist-gbdt', 'forest', 'linear')}
    json.dump(r, open(f'{out}/{name}.json', 'w'))
    print(name, {k: round(v['seconds'], 2) for k, v in r.items()}, flush=True)
