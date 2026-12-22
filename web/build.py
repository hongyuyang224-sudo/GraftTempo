"""Build a self-contained offline predictor and GitHub Pages entry point."""
import json
from pathlib import Path

web = Path(__file__).resolve().parent
root = web.parent
html = (web / "template.html").read_text(encoding="utf8")
params = json.loads((root / "weights/grafttempo.json").read_bytes())
assert params["model_name"] == "GraftTempo" and len(params["M"]["models"]) == 5
html = html.replace("/*WEIGHTS*/", json.dumps(params, allow_nan=False, separators=(",", ":")))
for slot, name in [("/*STYLE*/", "style.css"), ("<!--ART-->", "botany.svg"),
                   ("/*ENGINE*/", "engine.js"), ("/*APP*/", "app.js")]:
    assert html.count(slot) == 1
    html = html.replace(slot, (web / name).read_text(encoding="utf8"))
out = root / "docs"
out.mkdir(exist_ok=True)
(out / ".nojekyll").touch()
(out / "index.html").write_bytes(html.encode("utf8"))
