// Exact Python <-> JS parity verification suite for the GraftTempo model
const fs = require("fs");
const path = require("path");
const { predictPlant } = require("../web/engine.js");

const dir = __dirname;
const params = JSON.parse(fs.readFileSync(path.join(dir, "../weights/grafttempo.json"), "utf8"));
const cases = JSON.parse(fs.readFileSync(path.join(dir, "cases.json"), "utf8"));

const TOL = 1e-6;
let maxErr = 0;

function checkNum(label, a, b) {
  if (a === null && b === null) return;
  const err = Math.abs(a - b);
  if (err > maxErr) maxErr = err;
  if (!Number.isFinite(err) || err > TOL) {
    throw new Error(`Mismatch ${label}: JS=${a}, PY=${b}, err=${err}`);
  }
}

let passed = 0;
for (const c of cases) {
  if (c.expect_error) {
    let threw = false;
    try { predictPlant(c.values, params); } catch (_) { threw = true; }
    if (!threw) throw new Error(`Expected error for ${c.name}, but succeeded`);
    passed++;
    continue;
  }
  const got = predictPlant(c.values, params);
  const exp = c.expected;
  if (got.verdict !== exp.verdict || got.verdict_code !== exp.verdict_code) {
    throw new Error(`Verdict mismatch on ${c.name}: JS=${got.verdict_code}, PY=${exp.verdict_code}`);
  }
  if (got.anomaly_flag !== exp.anomaly_flag || got.carry_used !== exp.carry_used) {
    throw new Error(`Flag mismatch on ${c.name}`);
  }
  checkNum(`${c.name}.score_7d`, got.score_7d, exp.score_7d);
  checkNum(`${c.name}.score_6d`, got.score_6d, exp.score_6d);
  if (exp.diagnostics) {
    for (const k of ["R7", "early_spread", "bocpd_pcp2", "bocpd_er", "bocpd_shift", "bocpd_score", "hinge_r2", "last_drop_norm", "end_slope_norm"]) {
      checkNum(`${c.name}.diag.${k}`, got.diagnostics[k], exp.diagnostics[k]);
    }
    for (const k of ["hinge_tau", "hinge_kind", "consec_drop", "bocpd_cp_start", "collapse_warning"]) {
      if (got.diagnostics[k] !== exp.diagnostics[k]) {
        throw new Error(`Diag mismatch ${c.name}.${k}: JS=${got.diagnostics[k]}, PY=${exp.diagnostics[k]}`);
      }
    }
  }
  passed++;
}
console.log(`parity.cjs PASSED: ${passed}/${cases.length} cases matched within ${TOL} (maxAbsErr=${maxErr.toExponential(3)})`);
