# GraftTempo · Growth Recovery After Grafting

[**Open the English predictor**](https://hongyuyang224-sudo.github.io/GraftTempo/) · [Frozen weights](weights/grafttempo.json) · [Raw recordings and labels](data/raw/) · [Data guide](data/README.md)

GraftTempo screens grafted seedlings for growth recovery using daily electrical signals from the graft union. It helps identify seedlings to remeasure.

The reference is a **daily binary label for leaf area growth**. In cucumber grafted onto pumpkin, [Miao et al. (2021)](https://doi.org/10.1038/s41438-021-00580-5) examined vascular transport and biomass. In self-grafted watermelon, [Wang et al. (2025)](https://doi.org/10.1093/hr/uhae329) tracked scion true leaf area, measured fresh weight and graft union adhesion at corresponding time points, and separately assessed vascular connectivity with tracers. The screening labels below describe growth during healing. Vascular reconnection and graft survival require separate observations.

## Model architecture

<a href="figures/GraftTempo_architecture.svg"><img src="figures/GraftTempo_architecture.svg" width="100%" alt="GraftTempo combines anomaly detection, a seven-day growth classifier and a six-day retest ensemble. The highlighted path gives Retest Recommended."></a>

The example shows **Retest Recommended**. The six-day retest score is +0.181. The seven-day growth score (−1.577) and the anomaly score (−1.019) both fall below zero. The diagram uses the frozen model fitted on the full training set.

[Full-size SVG](figures/GraftTempo_architecture.svg) · [Editable SVG](figures/GraftTempo_architecture_editable.svg) · [Vector PDF](figures/GraftTempo_architecture.pdf)

## Run a prediction

Open the [web app](https://hongyuyang224-sudo.github.io/GraftTempo/) or download [the single HTML file](https://raw.githubusercontent.com/hongyuyang224-sudo/GraftTempo/main/docs/index.html) and open it offline. All inference runs in the browser. No server receives the readings. Load an example, enter daily values, or import a CSV with consecutive `day,median` rows. Export the result as JSON.

The study recorded about five minutes daily with a conductive hydrogel patch at the graft union. The graft date is D0. The first full window covers D0–D6. For each day, compute the median of the **absolute values of the filtered potential samples**. Preserve the study's signal scale (arbitrary units, a.u.). Use the most recent consecutive days in chronological order, on or after the graft date. Never bridge a missing day. Day numbers, batch, treatment, plant ID and past labels are excluded from model features.

The command line uses only the Python 3.9+ standard library.

```bash
python grafttempo.py --values "0.5557295,0.49522,0.475761,0.556325,0.6126535,0.57886,0.52812,0.602097"
```

```python
from grafttempo import predict_plant

result = predict_plant([0.5557295, 0.49522, 0.475761, 0.556325,
                        0.6126535, 0.57886, 0.52812, 0.602097])
print(result["verdict"])  # Likely Healed
```

### Interpreting the output

| Result | What triggered it | Next step |
|---|---|---|
| **Likely Healed** | The seven-day classifier detected a pattern associated with leaf area growth. | Check leaf area growth and assess the graft directly. |
| **Likely Unhealed** | Neither current branch nor an eligible previous window indicated recovery. | Continue daily monitoring. The result alone cannot establish graft failure. |
| **Retest Recommended** | The six-day retest ensemble or one eligible previous window suggested recovery. | Repeat the measurement and check leaf area. |
| **Abnormal Signal** | Anomaly detection flagged the current window. This takes priority over all other results. | Inspect the plant, patch contact and recording before interpreting growth. |

### Choosing a window

| Available readings | Computation | Interpretation |
|---|---|---|
| 6 | Five contrastively trained 1D CNNs, PCA and RBF SVMs | Only an early retest prompt is available. A full growth assessment and anomaly detection require seven days. |
| 7 | Seven-day logistic regression plus the six-day ensemble and an independent anomaly SVM | The growth classifier, retest ensemble and anomaly detection produce one of the four results above. |
| 8 | Compare the current and preceding seven-day windows | A previous trigger can prompt one retest if the previous window was free of anomalies and both current scores are negative. Carryover never propagates twice. |

Scores trigger at zero or above. They are decision margins. Scores have no probability calibration. The browser, JSON export and Python API share the same `verdict` text. The stable `verdict_code` distinguishes `retest_6d` from `retest_carry1` even though both display **Retest Recommended**. The `carry_used` flag records eligibility before the current anomaly override. Bayesian online change-point detection (BOCPD), segmented trend and decline indicators are auxiliary diagnostics. The legacy JSON field `bocpd_score` uses only the short-run posterior. The study’s BOCPD comparator uses three features.

### Reading the signal features

For a seven-day window, **U** is the sum of the last two absolute daily changes divided by the sum of all six. The browser displays U and exports it as `recent_change_share_U` for full windows. The seven-day logistic regression uses **R** (`R7`) and **F** (`early_spread`). With H and M the mean and median of the first four absolute changes and L the mean of the last two, R = L/(2H + L + ε) and F = (H − M)/(H + ε). The training-derived stabilizer ε makes R different from U. The six-day ensemble combines its own R and F with three principal components from each frozen CNN and averages five RBF SVM margins.

Within the same batch and day on D6–D7, the positive window had higher U in 85/96 positive–negative pairs (88.5%). The two-sided restricted permutation test (P = 0.0000482) exchanged paired D6 and D7 labels together, assuming exchangeability within batch and treatment. These comparisons reuse seedlings.

## Evidence and limitations

### Growth screening before the current anomaly check

Only batches 11.19 and 12.6 had daily growth labels (9 and 13 trajectories). Holding out each in turn excluded it from both contrastive pretraining and supervised fitting. The two folds used 396 and 366 unlabelled windows for pretraining and 20 and 16 supervised growth windows, respectively. The [105 held-out windows](data/holdout.csv) overlap within plants. Direct positives and both kinds of retest counted as positive for this analysis.

| Method | D6–D7 positives detected | D6–D7 negatives excluded | D8–D12 positives detected | Overall balanced accuracy |
|---|---:|---:|---:|---:|
| Day only (positive from D8) | 0/30 | 14/14 | 61/61 | 83.5% |
| BOCPD features + logistic regression | 24/30 | 10/14 | 50/61 | 76.4% |
| 7-day + HMM | 29/30 | 9/14 | 61/61 | 81.6% |
| 7-day branch | 24/30 | 13/14 | 43/61 | 83.2% |
| Both branches | 28/30 | 12/14 | 52/61 | 86.8% |
| **GraftTempo with one carryover** | **28/30** | **12/14** | **60/61** | **91.2%** |

**D6–D7** were the only days with both labels. Balanced accuracy (mean sensitivity and specificity) was 89.5% versus 50.0% for the day-only rule. Sensitivity was 93.3% (95% Wilson interval 78.7–98.2%) and specificity was 85.7% (60.1–96.0%). These intervals describe windows and ignore repeated observations of the same seedling. All eight extra detections from carryover occurred from D8 onward, when no negative windows were available to evaluate specificity.

**Overall**, the screen detected 88/91 positives and excluded 12/14 negatives. Balanced accuracy was 91.2% (95% bootstrap interval 81.1–99.0%). The difference from the day-only rule was +7.7 percentage points (paired 95% interval −2.5 to 17.2). This interval includes zero. We resampled 21 source groups within batches 20,000 times, keeping held-out predictions fixed and grouping the two 12.6 control records numbered 5 together. Both batches informed model selection. The intervals omit variation from refitting, selection and new batches.

The day-only cutoff was chosen on the training batch in each fold. The HMM smooths binary seven-day calls. The BOCPD comparison fits class-balanced logistic regression on three end-of-window features from Bayesian online change-point detection (probability of run length ≤ 2, expected run length and final segment shift). These comparisons use the same two held-out batches. Neither comparison runs as a decision branch in the released predictor.

### Four outcomes with anomaly checks taking priority

| Daily leaf area label | Likely Healed | Likely Unhealed | Retest Recommended | Abnormal Signal |
|---|---:|---:|---:|---:|
| Positive | 59 | 3 | 21 | 8 |
| Negative | 1 | 12 | 1 | 0 |
| **Total** | **60** | **15** | **22** | **8** |

The six-day branch prompted 14 retests and carryover prompted 8. The anomaly branch was evaluated by holding out one batch at a time across all seven batches. It flagged **5 of 6 evaluable events on the event day**. One further event lacked a complete window. Advance warning was not evaluated. It also flagged 8/105 regular labelled windows (7.6%, all growth-positive) and 66/417 unlabelled windows (15.8%). Without daily phenotypes, the latter flags cannot be classified as false alarms or unrecorded events.

The browser and Python release use a **full-data refit**. Running them on study records can give different results from the held-out predictions. Independent validation against vascular connectivity and survival remains pending.

## Reproduction

The [frozen artifact](weights/grafttempo.json) contains all five encoders, PCA projections, standardizers, support vectors, logistic coefficients, anomaly model and diagnostic constants. The original parameter file's SHA-256 is recorded as `source_sha256`. The name and descriptive metadata were updated for this release.

Run from the repository root. Python checks require no external packages. Browser-engine parity and browser tests use Node.js.

```bash
python tests/check_data.py
python tests/check_model.py
node tests/parity.cjs
python web/build.py
```

For UI tests, install Playwright locally with `npm install --no-save --package-lock=false playwright`, then run `node tests/browser.cjs` with Google Chrome installed. To test a deployed copy, append its URL. The build inlines the model and all assets into `docs/index.html`, served by GitHub Pages from `main /docs`.

### Refit on the released data

Use a clean Python 3.9 environment. The reference run used Python 3.9.13, PyTorch 2.7.1 CPU and the package versions in [training/requirements.txt](training/requirements.txt).

```bash
python -m pip install -r training/requirements.txt
python training/refit.py
```

The refit uses 417 unlabelled windows for contrastive training and 36 supervised reference windows (14 negative and the first positive per labelled trajectory) for the growth classifier and retest ensemble. The anomaly SVM uses all 111 labelled or event windows. The output goes to `build/refit.json` and is compared with the frozen scores across 528 seven-day windows. Differences across machine and library builds are possible. This command refits the deployed predictor. The exploratory holdout results are provided separately as a per-window audit table.
