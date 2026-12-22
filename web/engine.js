/* Exact JS inference engine mirroring grafttempo.py */
function _mean(xs) { return xs.reduce((s, v) => s + v, 0) / xs.length; }
function _dot(a, b) { return a.reduce((s, v, i) => s + v * b[i], 0); }
function _diff(x) { return x.slice(1).map((v, i) => v - x[i]); }
function _gelu(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const p = 0.3989422804014327 * Math.exp(-0.5 * x * x) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + 1.330274429 * t))));
  return x * (x >= 0 ? 1 - p : p);
}
function _conv1d(data, W, B) {
  const L = data[0].length;
  return W.map((f, j) => data[0].map((_, i) => {
    let acc = B[j];
    for (let c = 0; c < f.length; c++) {
      for (let k = 0; k < 3; k++) {
        const idx = i + k - 1;
        acc += f[c][k] * (idx >= 0 && idx < L ? data[c][idx] : 0);
      }
    }
    return _gelu(acc);
  }));
}
function _basic(x, e) {
  const a = _diff(x).map(Math.abs);
  const h = a.slice(0, -2).sort((u, v) => u - v);
  const l = _mean(a.slice(-2));
  const mu = _mean(h);
  const med = 0.5 * (h[Math.floor((h.length - 1) / 2)] + h[Math.floor(h.length / 2)]);
  return [l / (2 * mu + l + e), (mu - med) / (mu + e)];
}
function _scoreSix(x6, M) {
  const d = _diff(x6).map(u => u / M.scale);
  const inp = [d, d.map(Math.abs), d.map(() => 0)];
  return _mean(M.models.map(m => {
    const w = m.cnn;
    let y = _conv1d(inp, w["0.weight"], w["0.bias"]);
    y = _conv1d(y, w["2.weight"], w["2.bias"]);
    const h = y.map(q => _mean(q.slice(0, -2))).concat(y.map(q => _mean(q.slice(-2)))).map((v, i) => v - m.centre[i]);
    const f = _basic(x6, M.e6).concat(m.pc.map(c => _dot(c, h))).map((v, i) => (v - m.mu[i]) / m.std[i]);
    return m.sv.reduce((s, row, i) => s + m.dual[i] * Math.exp(-m.gamma * row.reduce((t, z, j) => t + (z - f[j]) ** 2, 0)), m.bias);
  }));
}
function _flagAnomaly(x7, M, G) {
  const d = _diff(x7), a = d.map(Math.abs);
  let run = 0;
  for (let i = 5; i >= 0 && d[i] < 0; i--) run++;
  const med5 = a.slice(0, 5).sort((u, v) => u - v)[2];
  const feat = [
    d[5] / Math.hypot(med5, M.scale0),
    (x7[6] - x7[4]) / (_mean(a) + M.scale0),
    run,
    (x7[6] - Math.max(...x7.slice(0, 6))) / (Math.max(...x7) - Math.min(...x7) + M.scale0)
  ];
  const h = feat.map((v, i) => (v - G.center[i]) / G.scale[i]);
  return G.sv.reduce((s, row, j) => s + G.coef[j] * Math.exp(-G.gamma * row.reduce((t, z, i) => t + (z - h[i]) ** 2, 0)), G.bias) >= 0;
}
function _lgamma(z) {
  // Lanczos approximation (g=7, accurate to ~1e-12 for z > 0)
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - _lgamma(1 - z);
  z -= 1;
  let x = c[0];
  for (let i = 1; i < 9; i++) x += c[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}
function _bocpdExact(x, cfg) {
  const n = x.length;
  const muRaw = _mean(x);
  const sdRaw = Math.sqrt(x.reduce((s, v) => s + (v - muRaw) ** 2, 0) / n);
  if (sdRaw < 1e-12) return { er: n, p_cp2: 0, cp_start: 0, post_shift: 0 };
  const z = x.map(v => (v - muRaw) / sdRaw);
  const h = cfg.hazard, mu0 = cfg.mu0, k0 = cfg.kappa0, a0 = cfg.alpha0, b0 = cfg.beta0;
  let mu2 = [mu0], k2 = [k0], a2 = [a0], b2 = [b0], Rp = [1];
  for (let t = 0; t < n; t++) {
    const xt = z[t];
    const lp = [];
    for (let k = 0; k <= t; k++) {
      const df = 2 * a2[k];
      const sc = b2[k] * (k2[k] + 1) / (a2[k] * k2[k]);
      lp.push(_lgamma(0.5 * (df + 1)) - _lgamma(0.5 * df) - 0.5 * Math.log(df * Math.PI * sc) - 0.5 * (df + 1) * Math.log1p(((xt - mu2[k]) ** 2) / (df * sc)));
    }
    const mlp = Math.max(...lp);
    const pred = lp.map(v => Math.exp(v - mlp));
    const Rc = new Array(t + 2).fill(0);
    let cpS = 0;
    for (let k = 0; k <= t; k++) {
      const wp = Rp[k] * pred[k];
      Rc[k + 1] = wp * (1 - h);
      cpS += wp * h;
    }
    Rc[0] = cpS;
    const tot = Rc.reduce((s, v) => s + v, 0);
    Rp = tot > 0 ? Rc.map(v => v / tot) : Rc;
    const mn = [mu0], kn = [k0], an = [a0], bn = [b0];
    for (let k = 0; k <= t; k++) {
      mn.push((k2[k] * mu2[k] + xt) / (k2[k] + 1));
      kn.push(k2[k] + 1);
      an.push(a2[k] + 0.5);
      bn.push(b2[k] + (k2[k] * (xt - mu2[k]) ** 2) / (2 * (k2[k] + 1)));
    }
    mu2 = mn; k2 = kn; a2 = an; b2 = bn;
  }
  const er = Rp.reduce((s, p, r) => s + r * p, 0);
  const p_cp2 = Rp[0] + Rp[1] + Rp[2];
  let bestR = 1, bestP = Rp[1];
  for (let r = 2; r < Rp.length; r++) if (Rp[r] > bestP) { bestP = Rp[r]; bestR = r; }
  const cp_start = Math.max(0, Math.min(n - 1, n - bestR));
  const post_shift = (x[n - 1] - x[cp_start]) / (sdRaw + 1e-6);
  return { er, p_cp2, cp_start, post_shift };
}
function _solve3x3(A, b) {
  const M = A.map((r, i) => r.concat([b[i]]));
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    const tmp = M[col]; M[col] = M[piv]; M[piv] = tmp;
    const d = M[col][col];
    if (Math.abs(d) < 1e-15) return [0, 0, 0];
    for (let j = col; j < 4; j++) M[col][j] /= d;
    for (let r = 0; r < 3; r++) if (r !== col) {
      const f = M[r][col];
      for (let j = col; j < 4; j++) M[r][j] -= f * M[col][j];
    }
  }
  return [M[0][3], M[1][3], M[2][3]];
}
function _hinge7(x7, e) {
  const n = 7, a = _diff(x7).map(Math.abs), denom = _mean(a) + e;
  const xm = _mean(x7), tm = 3;
  let stt = 0, sxt = 0;
  for (let i = 0; i < n; i++) { stt += (i - tm) ** 2; sxt += (i - tm) * (x7[i] - xm); }
  const b1 = sxt / stt;
  let sse1 = 0;
  for (let i = 0; i < n; i++) sse1 += ((x7[i] - xm) - b1 * (i - tm)) ** 2;
  let best = null;
  for (const tau of [2, 3, 4]) {
    const cols = x7.map((_, i) => [1, i, Math.max(0, i - tau)]);
    const AtA = [0, 1, 2].map(r => [0, 1, 2].map(c => cols.reduce((s, row) => s + row[r] * row[c], 0)));
    const Atb = [0, 1, 2].map(r => cols.reduce((s, row, k) => s + row[r] * x7[k], 0));
    const coef = _solve3x3(AtA, Atb);
    const sse = cols.reduce((s, row, k) => s + (x7[k] - (coef[0] + coef[1] * row[1] + coef[2] * row[2])) ** 2, 0);
    if (!best || sse < best.sse) best = { tau, sse, sl: coef[1], sr: coef[1] + coef[2] };
  }
  const r2 = sse1 > 1e-12 ? Math.max(0, 1 - best.sse / sse1) : 0;
  const kind = (best.sl < 0 && best.sr > 0) ? "v_rebound" : (best.sl > 0 && best.sr < 0) ? "inv_v_drop" : (best.sr >= best.sl) ? "accel_up" : "accel_down";
  return { hinge_tau: best.tau, hinge_r2: r2, hinge_kind: kind, end_slope_norm: best.sr / denom };
}
function predictPlant(values, PARAMS) {
  if (![6, 7, 8].includes(values.length) || values.some(v => !Number.isFinite(v) || v < 0 || v > 1e100)) {
    throw new Error("Enter 6 to 8 consecutive nonnegative daily medians.");
  }
  const x = values.map(Number);
  if (new Set(x.slice(-6)).size === 1) throw new Error("The last six values are identical. Check the recording.");
  const M = PARAMS.M, G = PARAMS.G;
  if (x.length === 6) {
    const s6 = _scoreSix(x, M);
    return {
      n_days: 6,
      verdict: s6 >= 0 ? "Early retest" : "No early flag",
      verdict_code: s6 >= 0 ? "early_retest" : "early_wait",
      score_7d: null, score_6d: s6, anomaly_flag: false, carry_used: false, prev_window: null, diagnostics: null
    };
  }
  const evalW7 = w7 => {
    const s7 = _dot(_basic(w7, M.e7), M.coef) + M.bias;
    const s6 = _scoreSix(w7.slice(-6), M);
    const flag = _flagAnomaly(w7, M, G);
    return { score_7d: s7, score_6d: s6, raw: (s7 >= 0 || s6 >= 0), anomaly_flag: flag };
  };
  const now = evalW7(x.slice(-7));
  const last = x.length === 8 ? evalW7(x.slice(0, 7)) : null;
  const carry = Boolean(!now.raw && last && last.raw && !last.anomaly_flag);
  let verdict = "No growth signal", code = "not_ready";
  if (now.anomaly_flag) { verdict = "Review required"; code = "anomaly_alert"; }
  else if (now.score_7d >= 0) { verdict = "Growth signal detected"; code = "healed_7d"; }
  else if (now.score_6d >= 0) { verdict = "Retest suggested"; code = "retest_6d"; }
  else if (carry) { verdict = "Retest carried forward"; code = "retest_carry1"; }

  const x7 = x.slice(-7);
  const bf = _basic(x7, M.e7), d = _diff(x7), a = d.map(Math.abs);
  let run = 0; for (let i = 5; i >= 0 && d[i] < 0; i--) run++;
  const lastDrop = d[5] / (_mean(a) + M.e7);
  const bp = _bocpdExact(x7, PARAMS.bocpd);
  const hg = _hinge7(x7, M.e7);
  const bscore = PARAMS.bocpd_lr_ref.coef * bp.p_cp2 + PARAMS.bocpd_lr_ref.bias;
  return {
    n_days: x.length, verdict, verdict_code: code,
    score_7d: now.score_7d, score_6d: now.score_6d, anomaly_flag: now.anomaly_flag,
    carry_used: carry, prev_window: last,
    diagnostics: {
      R7: bf[0], early_spread: bf[1],
      bocpd_pcp2: bp.p_cp2, bocpd_er: bp.er, bocpd_shift: bp.post_shift, bocpd_cp_start: bp.cp_start, bocpd_score: bscore,
      hinge_tau: hg.hinge_tau, hinge_r2: hg.hinge_r2, hinge_kind: hg.hinge_kind,
      consec_drop: run, last_drop_norm: lastDrop, end_slope_norm: hg.end_slope_norm,
      collapse_warning: Boolean(run >= 2 && lastDrop <= -0.6)
    }
  };
}
if (typeof module !== "undefined") module.exports = { predictPlant };
