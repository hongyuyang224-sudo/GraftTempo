# -*- coding: utf-8 -*-
"""Standalone, zero-external-dependency inference engine and CLI for the
GraftTempo plant-grafting electrical signal model + BOCPD diagnostics.

Uses ONLY Python 3.9+ standard library (`math`, `json`, `pathlib`, `argparse`).
Inputs: 6, 7, or 8 consecutive daily absolute filtered medians (post-graft D0+).
NO date, day number, batch, treatment, ID, or historical ground-truth label!

CLI usage:
    python grafttempo.py --values "0.52,0.54,0.51,0.50,0.48,0.53,0.56"
    python grafttempo.py 0.52 0.54 0.51 0.50 0.48 0.53 0.56 0.55
"""
from __future__ import annotations

import argparse
import json
import math
import pathlib
import sys
from typing import Any

HERE = pathlib.Path(__file__).resolve().parent
PARAMS_PATH = HERE / "weights/grafttempo.json"


def _mean(xs: list[float]) -> float:
    return sum(xs) / len(xs)


def _dot(a: list[float], b: list[float]) -> float:
    return sum(u * v for u, v in zip(a, b))


def _diff(x: list[float]) -> list[float]:
    return [x[i + 1] - x[i] for i in range(len(x) - 1)]


def _gelu(x: float) -> float:
    # Exact Abramowitz & Stegun approximation matching JS calculator bit-for-bit
    t = 1.0 / (1.0 + 0.2316419 * abs(x))
    p = (
        0.3989422804014327
        * math.exp(-0.5 * x * x)
        * t
        * (
            0.31938153
            + t
            * (
                -0.356563782
                + t * (1.781477937 + t * (-1.821255978 + 1.330274429 * t))
            )
        )
    )
    return x * (1.0 - p if x >= 0.0 else p)


def _conv1d(data: list[list[float]], W: list[list[list[float]]], B: list[float]) -> list[list[float]]:
    L = len(data[0])
    out = []
    for j, f in enumerate(W):
        bj = B[j]
        row = []
        for i in range(L):
            acc = bj
            for c, fc in enumerate(f):
                dc = data[c]
                for k in range(3):
                    idx = i + k - 1
                    val = dc[idx] if 0 <= idx < L else 0.0
                    acc += fc[k] * val
            row.append(_gelu(acc))
        out.append(row)
    return out


def _basic(x: list[float], e: float) -> list[float]:
    a = [abs(v) for v in _diff(x)]
    h = sorted(a[:-2])
    l_val = _mean(a[-2:])
    mu = _mean(h)
    mid_lo = (len(h) - 1) // 2
    mid_hi = len(h) // 2
    med = 0.5 * (h[mid_lo] + h[mid_hi])
    return [l_val / (2.0 * mu + l_val + e), (mu - med) / (mu + e)]


def _score_six(x6: list[float], M: dict[str, Any]) -> float:
    d = [v / M["scale"] for v in _diff(x6)]
    inp = [d, [abs(v) for v in d], [0.0 for _ in d]]
    scores = []
    for m in M["models"]:
        w = m["cnn"]
        y = _conv1d(inp, w["0.weight"], w["0.bias"])
        y = _conv1d(y, w["2.weight"], w["2.bias"])
        h_raw = [_mean(q[:-2]) for q in y] + [_mean(q[-2:]) for q in y]
        h = [v - c for v, c in zip(h_raw, m["centre"])]
        f_raw = _basic(x6, M["e6"]) + [_dot(pc, h) for pc in m["pc"]]
        f = [(v - mu) / sd for v, mu, sd in zip(f_raw, m["mu"], m["std"])]
        s = m["bias"]
        gam = m["gamma"]
        for sv_row, dual in zip(m["sv"], m["dual"]):
            dist2 = sum((z - fv) ** 2 for z, fv in zip(sv_row, f))
            s += dual * math.exp(-gam * dist2)
        scores.append(s)
    return _mean(scores)


def _flag_anomaly(x7: list[float], M: dict[str, Any], G: dict[str, Any]) -> bool:
    d = _diff(x7)
    a = [abs(v) for v in d]
    run = 0
    for i in range(5, -1, -1):
        if d[i] < 0.0:
            run += 1
        else:
            break
    med5 = sorted(a[:5])[2]
    rng = max(x7) - min(x7)
    feat = [
        d[5] / math.hypot(med5, M["scale0"]),
        (x7[6] - x7[4]) / (_mean(a) + M["scale0"]),
        float(run),
        (x7[6] - max(x7[:6])) / (rng + M["scale0"]),
    ]
    h = [(v - c) / s for v, c, s in zip(feat, G["center"], G["scale"])]
    score = G["bias"]
    gam = G["gamma"]
    for sv_row, coef in zip(G["sv"], G["coef"]):
        dist2 = sum((rv - hv) ** 2 for rv, hv in zip(sv_row, h))
        score += coef * math.exp(-gam * dist2)
    return score >= 0.0


def _bocpd_exact(x: list[float], cfg: dict[str, Any]) -> dict[str, Any]:
    """Exact Adams & MacKay (2007) Normal-Inverse-Gamma conjugate BOCPD."""
    n = len(x)
    mu_raw = _mean(x)
    var_raw = sum((v - mu_raw) ** 2 for v in x) / n
    sd_raw = math.sqrt(var_raw)
    if sd_raw < 1e-12:
        return {"er": float(n), "p_cp2": 0.0, "cp_start": 0, "post_shift": 0.0}
    z = [(v - mu_raw) / sd_raw for v in x]
    hazard = float(cfg["hazard"])
    mu0 = float(cfg["mu0"])
    kappa0 = float(cfg["kappa0"])
    alpha0 = float(cfg["alpha0"])
    beta0 = float(cfg["beta0"])

    muT = [mu0]
    kappaT = [kappa0]
    alphaT = [alpha0]
    betaT = [beta0]
    R_prev = [1.0]

    for t in range(n):
        xt = z[t]
        log_pred = []
        for k in range(t + 1):
            df = 2.0 * alphaT[k]
            scale = betaT[k] * (kappaT[k] + 1.0) / (alphaT[k] * kappaT[k])
            lp = (
                math.lgamma(0.5 * (df + 1.0))
                - math.lgamma(0.5 * df)
                - 0.5 * math.log(df * math.pi * scale)
                - 0.5 * (df + 1.0) * math.log1p(((xt - muT[k]) ** 2) / (df * scale))
            )
            log_pred.append(lp)
        m_lp = max(log_pred)
        pred = [math.exp(lp - m_lp) for lp in log_pred]

        R_cur = [0.0] * (t + 2)
        cp_sum = 0.0
        for k in range(t + 1):
            w_p = R_prev[k] * pred[k]
            R_cur[k + 1] = w_p * (1.0 - hazard)
            cp_sum += w_p * hazard
        R_cur[0] = cp_sum
        tot = sum(R_cur)
        if tot > 0.0:
            R_cur = [v / tot for v in R_cur]
        R_prev = R_cur

        mu_new = [mu0] + [(kappaT[k] * muT[k] + xt) / (kappaT[k] + 1.0) for k in range(t + 1)]
        kappa_new = [kappa0] + [kappaT[k] + 1.0 for k in range(t + 1)]
        alpha_new = [alpha0] + [alphaT[k] + 0.5 for k in range(t + 1)]
        beta_new = [beta0] + [
            betaT[k] + (kappaT[k] * (xt - muT[k]) ** 2) / (2.0 * (kappaT[k] + 1.0))
            for k in range(t + 1)
        ]
        muT, kappaT, alphaT, betaT = mu_new, kappa_new, alpha_new, beta_new

    er = sum(r * p for r, p in enumerate(R_prev))
    p_cp2 = sum(R_prev[:3])
    best_r = 1
    best_p = R_prev[1]
    for r in range(2, len(R_prev)):
        if R_prev[r] > best_p:
            best_p = R_prev[r]
            best_r = r
    cp_start = max(0, min(n - 1, n - best_r))
    post_shift = (x[-1] - x[cp_start]) / (sd_raw + 1e-6)
    return {"er": er, "p_cp2": p_cp2, "cp_start": cp_start, "post_shift": post_shift}


def _solve_3x3(A: list[list[float]], b: list[float]) -> list[float]:
    M = [A[i][:] + [b[i]] for i in range(3)]
    for col in range(3):
        piv = max(range(col, 3), key=lambda r: abs(M[r][col]))
        M[col], M[piv] = M[piv], M[col]
        d = M[col][col]
        if abs(d) < 1e-15:
            return [0.0, 0.0, 0.0]
        for j in range(col, 4):
            M[col][j] /= d
        for r in range(3):
            if r != col:
                f = M[r][col]
                for j in range(col, 4):
                    M[r][j] -= f * M[col][j]
    return [M[0][3], M[1][3], M[2][3]]


def _hinge_7(x7: list[float], e: float) -> dict[str, Any]:
    n = 7
    a = [abs(v) for v in _diff(x7)]
    denom = _mean(a) + e
    t_mean = 3.0
    x_mean = _mean(x7)
    s_tt = sum((i - t_mean) ** 2 for i in range(n))
    b1 = sum((i - t_mean) * (x7[i] - x_mean) for i in range(n)) / s_tt
    sse1 = sum(((x7[i] - x_mean) - b1 * (i - t_mean)) ** 2 for i in range(n))

    best = None
    for tau in (2, 3, 4):
        cols = [[1.0, float(i), float(max(0, i - tau))] for i in range(n)]
        AtA = [[sum(cols[k][r] * cols[k][c] for k in range(n)) for c in range(3)] for r in range(3)]
        Atb = [sum(cols[k][r] * x7[k] for k in range(n)) for r in range(3)]
        coef = _solve_3x3(AtA, Atb)
        sse = sum((x7[k] - (coef[0] + coef[1] * cols[k][1] + coef[2] * cols[k][2])) ** 2 for k in range(n))
        if best is None or sse < best["sse"]:
            sl = coef[1]
            sr = coef[1] + coef[2]
            best = {"tau": tau, "sse": sse, "sl": sl, "sr": sr}

    r2_gain = max(0.0, 1.0 - best["sse"] / sse1) if sse1 > 1e-12 else 0.0
    sl, sr = best["sl"], best["sr"]
    if sl < 0.0 and sr > 0.0:
        kind = "v_rebound"
    elif sl > 0.0 and sr < 0.0:
        kind = "inv_v_drop"
    elif sr >= sl:
        kind = "accel_up"
    else:
        kind = "accel_down"
    return {
        "hinge_tau": best["tau"],
        "hinge_r2": r2_gain,
        "hinge_kind": kind,
        "end_slope_norm": sr / denom,
    }


def _diagnostics_7(x7: list[float], params: dict[str, Any]) -> dict[str, Any]:
    M = params["M"]
    b_feat = _basic(x7, M["e7"])
    d = _diff(x7)
    a = [abs(v) for v in d]
    consec_drop = 0
    for i in range(5, -1, -1):
        if d[i] < 0.0:
            consec_drop += 1
        else:
            break
    last_drop_norm = d[5] / (_mean(a) + M["e7"])
    bp = _bocpd_exact(x7, params["bocpd"])
    hg = _hinge_7(x7, M["e7"])
    bp_ref = params["bocpd_lr_ref"]
    bocpd_score = bp_ref["coef"] * bp["p_cp2"] + bp_ref["bias"]
    return {
        "R7": b_feat[0],
        "early_spread": b_feat[1],
        "bocpd_pcp2": bp["p_cp2"],
        "bocpd_er": bp["er"],
        "bocpd_shift": bp["post_shift"],
        "bocpd_cp_start": bp["cp_start"],
        "bocpd_score": bocpd_score,
        "hinge_tau": hg["hinge_tau"],
        "hinge_r2": hg["hinge_r2"],
        "hinge_kind": hg["hinge_kind"],
        "consec_drop": consec_drop,
        "last_drop_norm": last_drop_norm,
        "end_slope_norm": hg["end_slope_norm"],
        "collapse_warning": bool(consec_drop >= 2 and last_drop_norm <= -0.6),
    }


def load_params(path: pathlib.Path = PARAMS_PATH) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def predict_plant(values: list[float], params: dict[str, Any] | None = None) -> dict[str, Any]:
    """Screen for growth recovery against daily leaf area growth labels and report diagnostics."""
    if params is None:
        params = load_params()
    if len(values) not in (6, 7, 8):
        raise ValueError("Enter 6 to 8 consecutive nonnegative daily medians.")
    if any(isinstance(v, bool) for v in values):
        raise ValueError("Boolean inputs are invalid.")
    x = [float(v) for v in values]
    if any((not math.isfinite(v)) or v < 0.0 or v > 1e100 for v in x):
        raise ValueError("Enter 6 to 8 consecutive nonnegative daily medians.")
    if len(set(x[-6:])) == 1:
        raise ValueError("The last six values are identical. Check the recording.")

    M = params["M"]
    G = params["G"]

    if len(x) == 6:
        s6 = _score_six(x, M)
        return {
            "n_days": 6,
            "verdict": "Early Retest Recommended" if s6 >= 0.0 else "No Early Flag",
            "verdict_code": "early_retest" if s6 >= 0.0 else "early_wait",
            "score_7d": None,
            "score_6d": s6,
            "anomaly_flag": False,
            "carry_used": False,
            "prev_window": None,
            "diagnostics": None,
        }

    def eval_w7(w7: list[float]) -> dict[str, Any]:
        s7 = _dot(_basic(w7, M["e7"]), M["coef"]) + M["bias"]
        s6 = _score_six(w7[-6:], M)
        flag = _flag_anomaly(w7, M, G)
        return {"score_7d": s7, "score_6d": s6, "raw": (s7 >= 0.0 or s6 >= 0.0), "anomaly_flag": flag}

    now = eval_w7(x[-7:])
    last = eval_w7(x[:7]) if len(x) == 8 else None
    carry = bool((not now["raw"]) and (last is not None) and last["raw"] and (not last["anomaly_flag"]))

    if now["anomaly_flag"]:
        verdict, code = "Abnormal Signal", "anomaly_alert"
    elif now["score_7d"] >= 0.0:
        verdict, code = "Likely Healed", "healed_7d"
    elif now["score_6d"] >= 0.0:
        verdict, code = "Retest Recommended", "retest_6d"
    elif carry:
        verdict, code = "Retest Recommended", "retest_carry1"
    else:
        verdict, code = "Likely Unhealed", "not_ready"

    return {
        "n_days": len(x),
        "verdict": verdict,
        "verdict_code": code,
        "score_7d": now["score_7d"],
        "score_6d": now["score_6d"],
        "anomaly_flag": now["anomaly_flag"],
        "carry_used": carry,
        "prev_window": last,
        "diagnostics": _diagnostics_7(x[-7:], params),
    }


def _parse_cli_values(args: argparse.Namespace) -> list[float]:
    raw_tokens: list[str] = []
    if args.values:
        txt = args.values.strip()
        for sep in ("，", "、", "；", ";"):
            txt = txt.replace(sep, ",")
        if txt.startswith(",") or txt.endswith(",") or ",," in "".join(txt.split()):
            raise ValueError("Missing value. Do not join readings across a gap.")
        raw_tokens = [t for t in txt.replace(",", " ").split() if t]
    elif args.nums:
        raw_tokens = args.nums
    else:
        raise ValueError("Supply 6 to 8 daily values as arguments or use --values.")
    return [float(t) for t in raw_tokens]


def main() -> None:
    parser = argparse.ArgumentParser(description="GraftTempo | Screen for growth recovery after grafting using daily electrical signals. The reference is leaf area growth.")
    parser.add_argument("nums", nargs="*", help="6 to 8 daily medians of absolute potential")
    parser.add_argument("--values", type=str, default="", help="6 to 8 comma- or space-separated values")
    parser.add_argument("--params", type=str, default=str(PARAMS_PATH), help="GraftTempo JSON weights")
    args = parser.parse_args()
    try:
        vals = _parse_cli_values(args)
        params = load_params(pathlib.Path(args.params))
        res = predict_plant(vals, params)
        print(json.dumps(res, ensure_ascii=False, indent=2))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
