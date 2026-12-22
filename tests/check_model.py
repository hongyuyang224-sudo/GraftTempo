"""Run frozen regression cases and check the offline distribution."""
import json
from pathlib import Path
import math
import sys

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from grafttempo import load_params, predict_plant

params = load_params()
assert params["model_name"] == "GraftTempo"
html = (root / "docs/index.html").read_text(encoding="utf8")
assert json.loads(html.split("const WEIGHTS = ", 1)[1].split(";\n", 1)[0]) == params
for file in ("engine.js", "app.js", "style.css", "botany.svg"):
    assert (root / "web" / file).read_text(encoding="utf8") in html


def check(got, expected):
    if isinstance(expected, dict):
        assert got.keys() == expected.keys()
        for k in got:
            check(got[k], expected[k])
    elif isinstance(expected, float):
        assert math.isclose(got, expected, rel_tol=1e-9, abs_tol=1e-9)
    else:
        assert got == expected


cases = json.loads((root / "tests/cases.json").read_bytes())
for case in cases:
    try:
        result = predict_plant(case["values"], params)
    except ValueError:
        assert case.get("expect_error"), case["name"]
    else:
        check(result, case["expected"])
print("Offline assets and Python predictions verified on", len(cases), "cases.")
