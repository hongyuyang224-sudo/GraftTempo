"""Check released source workbooks, label joins, medians, windows and evaluation counts."""
import csv
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from statistics import median
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from contextlib import ExitStack

data = Path(__file__).resolve().parents[1] / "data"
index = json.loads((data / "index.json").read_bytes())


def rows(name):
    with (data / name).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def points(buf):
    with ZipFile(BytesIO(buf)) as book:
        sheet = ET.fromstring(book.read("xl/worksheets/sheet1.xml"))
        return [float(row[1].findtext("{*}v")) for row in sheet.findall(".//{*}row")[1:]]


daily = {(q["plant"], int(q["day"])): q for q in rows("daily.csv")}
expected = {}
linked = 0
with ExitStack() as stack:
    archives = {}
    for name, digest in index["archives"].items():
        path = data / "raw" / name
        assert sha256(path.read_bytes()).hexdigest() == digest, name
        archives[name] = stack.enter_context(ZipFile(path))
    for q in index["daily"]:
        key = (q["plant"], q["day"])
        for kind in ("raw", "filtered"):
            if kind not in q:
                continue
            a = q[kind]
            buf = archives[a["source"]].read(a["path"])
            assert sha256(buf).hexdigest() == a["file_sha256"]
            if kind == "filtered":
                if "label_path" in q:
                    source = archives["labels.zip"].read(q["label_path"])
                    assert sha256(source).hexdigest() == a["original_sha256"]
                    assert int(q["label_path"].split("/")[3]) == q["source_label"]
                    linked += 1
                values = points(buf)
                expected[key] = median(map(abs, values))
                assert len(values) == int(daily[key]["n"])
                assert expected[key] == float(daily[key]["median"]), key
                assert daily[key]["day_label"] == ("" if q["label"] is None else str(q["label"]))
    for a in index["review"] + index["evidence"]:
        assert sha256(archives[a["source"]].read(a["path"])).hexdigest() == a["file_sha256"]
assert len(expected) == len(daily) == 1214 and linked == 259
windows = rows("windows.csv")
rebuilt = []
for plant in index["plants"]:
    p, event = plant["plant"], plant["event_day"]
    for t in plant["filtered_days"]:
        if t < 6 or (event is not None and t > event):
            continue
        keys = [(p, k) for k in range(t - 6, t + 1)]
        if all(key in expected for key in keys):
            label = "2" if event == t else daily[p, t]["day_label"]
            rebuilt.append((p, t, label, [expected[k] for k in keys]))
assert len(windows) == len(rebuilt) == 528
for i, r in enumerate(windows):
    assert int(r["index"]) == i
    assert rebuilt[i] == (r["plant"], int(r["day"]), r["target"], [float(r[f"v{k}"]) for k in range(7)])
out = rows("holdout.csv")
assert sorted(int(r["index"]) for r in out) == [i for i, r in enumerate(windows) if r["target"]]
for q in out:
    assert all(q[k] == windows[int(q["index"])][k] for k in ["plant", "day", "target"])
for target in "012":
    subset = [q for q in out if q["target"] == target]
    print("target", target, "windows", len(subset), "counts", {k: sum(int(q[k]) for q in subset)
          for k in ("seven", "six_or_seven", "with_carry", "review")})
# Table S1 counts correct calls before the current anomaly override.
regular = [q for q in out if q["target"] in ("0", "1")]
assert len(regular) == 105 and len({q["plant"] for q in regular}) == 22
early = [q for q in regular if int(q["day"]) in (6, 7)]
late = [q for q in regular if 8 <= int(q["day"]) <= 12]
assert Counter(q["target"] for q in early) == {"1": 30, "0": 14}
assert Counter(q["target"] for q in late) == {"1": 61}
for key, counts in [("seven", (24, 13, 43)), ("six_or_seven", (28, 12, 52)),
                    ("with_carry", (28, 12, 60))]:
    assert (sum(q[key] == "1" for q in early if q["target"] == "1"),
            sum(q[key] == "0" for q in early if q["target"] == "0"),
            sum(q[key] == "1" for q in late)) == counts
assert all(q["six_or_seven"] == q["with_carry"] for q in early)

# Table 2 counts operational outcomes after the anomaly override.
def outcome(q):
    for key in ("review", "seven", "six_or_seven", "with_carry"):
        if q[key] == "1":
            return key
    return "negative"


assert Counter(outcome(q) for q in regular if q["target"] == "1") == {
    "seven": 59, "negative": 3, "six_or_seven": 13, "with_carry": 8, "review": 8}
assert Counter(outcome(q) for q in regular if q["target"] == "0") == {
    "seven": 1, "negative": 12, "six_or_seven": 1}
assert sum(q["target"] == "2" for q in out) == 6
assert sum(int(q["review"]) for q in out if q["target"] == "2") == 5
print("Source archives, 259 label links, 1214 daily medians and 528 windows verified.")
