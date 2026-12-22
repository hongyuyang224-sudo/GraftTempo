"""Refit GraftTempo on the released windows. Never overwrite the frozen artifact."""
import csv
import json
from pathlib import Path
import sys
import numpy as np
from sklearn.decomposition import PCA
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from encoder import input_data, train, torch, seeds

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from grafttempo import load_params, predict_plant, _bocpd_exact


def table(filename):
    with (ROOT / "data" / filename).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def basic(v, fit):
    a = np.abs(np.diff(v, axis=1))
    eps = np.quantile(a[fit], 0.25)
    early = a[:, :-2]
    mean = early.mean(1)
    late = a[:, -2:].mean(1)
    return eps, np.c_[late / (2 * mean + late + eps),
                      (mean - np.median(early, axis=1)) / (mean + eps)]


def logit(features, labels):
    sc = StandardScaler().fit(features)
    clf = LogisticRegression(C=1, max_iter=2000, class_weight="balanced")
    clf.fit(sc.transform(features), labels)
    coef = clf.coef_[0] / sc.scale_
    return coef, clf.intercept_[0] - coef @ sc.mean_


def svm(features, labels):
    sc = StandardScaler().fit(features)
    clf = SVC(C=1, gamma="scale", class_weight="balanced")
    clf.fit(sc.transform(features), labels)
    return dict(center=sc.mean_, scale=sc.scale_, sv=clf.support_vectors_,
                coef=clf.dual_coef_[0], bias=clf.intercept_[0], gamma=clf._gamma)


def review_features(w, floor):
    d = np.diff(w, axis=1)
    runs = np.cumprod(d[:, ::-1] < 0, axis=1).sum(1)
    return np.c_[d[:, -1] / np.hypot(np.median(abs(d[:, :-1]), 1), floor),
                 (w[:, -1] - w[:, -3]) / (abs(d).mean(1) + floor), runs,
                 (w[:, -1] - w[:, :-1].max(1)) / (np.ptp(w, axis=1) + floor)]


def main():
    rows = table("windows.csv")
    w = np.array([[float(r[f"v{i}"]) for i in range(7)] for r in rows])
    y = np.array([int(r["target"] or -1) for r in rows])
    plant = np.array([r["plant"] for r in rows])
    unit = np.array([p.replace("12.6/ck2/", "12.6/ck/").replace("12.6/ck3/", "12.6/ck/") for p in plant])
    pre = y < 0
    supervised = y == 0
    for p in np.unique(plant[y == 1]):
        supervised[np.flatnonzero((plant == p) & (y == 1))[0]] = True
    assert (pre.sum(), supervised.sum(), (y >= 0).sum()) == (417, 36, 111)
    assert not set(unit[supervised]) & set(unit[pre])
    daily = {(r["plant"], int(r["day"])): float(r["median"]) for r in table("daily.csv")}
    sources = np.unique(plant[(y == 0) | (y == 1)])
    first_nine = np.array([[daily[p, t] for t in range(9)] for p in sources])
    floor = np.quantile(abs(np.diff(first_nine, axis=1)), .25)
    gate = svm(review_features(w, floor)[y >= 0], (y[y >= 0] == 2).astype(int))
    e7, seven = basic(w, supervised)
    coef, bias = logit(seven[supervised], y[supervised])
    e6, six = basic(w[:, -6:], supervised)
    x, scale = input_data(w[:, -6:], pre)
    models = []
    for seed in seeds:
        net, _ = train(x, pre, seed, "contrast", unit)
        net.eval()
        with torch.no_grad():
            h = net(x).numpy()
        pc = PCA(n_components=3, svd_solver="full").fit(h[supervised])
        f = np.c_[six, pc.transform(h)]
        s = svm(f[supervised], y[supervised])
        models.append(dict(seed=seed, cnn={k: v.detach().numpy() for k, v in net.enc.state_dict().items()},
                           centre=pc.mean_, pc=pc.components_, mu=s["center"], std=s["scale"],
                           sv=s["sv"], dual=s["coef"], bias=s["bias"], gamma=s["gamma"]))
    cfg = dict(hazard=.25, mu0=0., kappa0=1., alpha0=1., beta0=1.)
    bp = np.array([_bocpd_exact(v, cfg)["p_cp2"] for v in w[supervised]])
    a, b = logit(bp[:, None], y[supervised])
    result = dict(model_name="GraftTempo", version="refit",
                  M=dict(e6=e6, e7=e7, coef=coef, bias=bias, models=models, scale=scale, scale0=floor),
                  G=gate, bocpd=cfg, bocpd_lr_ref=dict(coef=a[0], bias=b))
    path = ROOT / "build" / "refit.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(result, allow_nan=False, default=lambda v: v.tolist()), encoding="utf8")
    frozen = load_params()
    refit = load_params(path)
    errors, flips = [], 0
    for v in w.tolist():
        original, new = [predict_plant(v, p) for p in (frozen, refit)]
        flips += original["verdict_code"] != new["verdict_code"]
        errors.append([abs(original[k] - new[k]) for k in ("score_6d", "score_7d")])
    print("Refit saved to", path)
    print("Max absolute 6d/7d score differences", np.max(errors, axis=0), "verdict differences", flips)
    print("Gate scale", floor, "vs", frozen["M"]["scale0"], "BOCPD reference", a[0], b)
    if flips:
        raise SystemExit("Refit differs from the frozen artifact. Check environment and input data.")


if __name__ == "__main__":
    main()
