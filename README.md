# GraftTempo · Plant Graft Healing Predictor

[**Open the English predictor**](https://hongyuyang224-sudo.github.io/GraftTempo/) · [Frozen weights](weights/grafttempo.json) · [Raw recordings and labels](data/raw/) · [Data guide](data/README.md)

Assess graft healing status from daily electrical signals using machine learning.

GraftTempo assesses graft healing status using leaf area growth of the growing leaves as an indicator of growth recovery during graft healing ([Miao et al., 2021](https://doi.org/10.1038/s41438-021-00580-5); [Wang et al., 2025](https://doi.org/10.1093/hr/uhae329)). The training labels record leaf area growth. Leaf area alone cannot confirm complete vascular reconnection. Tissue healing, vascular reconnection and graft survival require separate observations.

## Model architecture

<a href="figures/GraftTempo_architecture.svg"><img src="figures/GraftTempo_architecture.svg" width="100%" alt="GraftTempo combines anomaly detection, a seven-day healing classifier and a six-day retest ensemble. The highlighted path gives Retest Recommended."></a>

The example shows **Retest Recommended**. The six-day retest score is +0.181. The seven-day healing score (−1.577) and the anomaly score (−1.019) both fall below zero. The diagram uses the frozen model fitted on the full training set.

[Full-size SVG](figures/GraftTempo_architecture.svg) · [Editable SVG](figures/GraftTempo_architecture_editable.svg) · [Vector PDF](figures/GraftTempo_architecture.pdf)

## Run a prediction

Open the [web app](https://hongyuyang224-sudo.github.io/GraftTempo/) or download [the single HTML file](https://raw.githubusercontent.com/hongyuyang224-sudo/GraftTempo/main/docs/index.html) and open it offline. All inference runs in the browser. No server receives the readings. Load an example, enter daily values, or import a CSV with consecutive `day,median` rows. Export the result as JSON.

For each day, compute the median of the **absolute values of the filtered potential samples**. Preserve the study's signal scale. Use the most recent consecutive days in chronological order, on or after the graft date. Never bridge a missing day. Day numbers, treatment and past labels are excluded from model features.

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
| **Likely Healed** | The seven-day healing classifier detected a pattern associated with leaf area growth. | Check leaf area growth and assess the graft directly. |
| **Likely Unhealed** | Neither current branch nor an eligible previous window indicated recovery. | Continue daily monitoring. The result alone cannot establish graft failure. |
| **Retest Recommended** | The six-day retest ensemble or one eligible previous window suggested recovery. | Repeat the measurement and check leaf area. |
| **Abnormal Signal** | Anomaly detection flagged the current window. This takes priority over all other results. | Inspect the plant, patch contact and recording before assessing healing. |

### Choosing a window

| Available readings | Computation | Interpretation |
|---|---|---|
| 6 | Five contrastively trained 1D CNNs, PCA and RBF SVMs | Only an early retest prompt is available. A healing assessment and anomaly detection require seven days. |
| 7 | Seven-day logistic regression plus the six-day ensemble and an independent anomaly SVM | The healing classifier, retest ensemble and anomaly detection produce one of the four results above. |
| 8 | Compare the current and preceding seven-day windows | A previous trigger can prompt one retest if the previous window was free of anomalies and both current scores are negative. Carryover never propagates twice. |

Scores trigger at zero or above. They are decision margins. Healing probabilities have not been calibrated. The browser, JSON export and Python API share the same `verdict` text. The stable `verdict_code` distinguishes `retest_6d` from `retest_carry1` even though both display **Retest Recommended**. The `carry_used` flag records eligibility before the current anomaly override. Bayesian online change-point detection (BOCPD), segmented trend and decline indicators are auxiliary diagnostics.

## Evidence and limitations

The study contains **103 trajectories across seven batches**. Only 22 trajectories in two batches have daily leaf area labels. Some windows overlap by six days. Different identifiers for two control seedlings may refer to the same physical source. Both were kept in the same batch.

The exploratory [batch holdout evaluation](data/holdout.csv) used 105 overlapping windows with **leaf area growth labels**. It counted retests as positive before anomaly detection.

| Rule | Growth windows detected | Negative windows flagged | Balanced accuracy |
|---|---:|---:|---:|
| Seven-day healing classifier | 67 / 91 | 1 / 14 | 83.2% |
| Plus six-day retest | 80 / 91 | 2 / 14 | 86.8% |
| Plus one carryover | 88 / 91 | 2 / 14 | 91.2% |

Anomaly detection flagged 5 of 6 evaluable events on the event day and 8 of 91 growth-positive windows. One additional event lacked an event-day recording. The 91.2% figure measures agreement with leaf area growth status before anomaly detection. Accuracy for tissue healing remains unknown. All labelled negative windows ended on days 6 or 7. Later false positives and reversals in growth status remain uncertain.

These batches informed model selection. Independent prospective validation is pending. The released predictor uses a full-data refit. Running it on the same records will give different results from held-out evaluation.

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

The refit uses 417 unlabelled windows for contrastive training and 36 supervised reference windows (14 negative and the first positive per labelled trajectory) for the healing classifier and retest ensemble. The anomaly SVM uses all 111 labelled or event windows. The output goes to `build/refit.json` and is compared with the frozen scores across 528 seven-day windows. Differences across machine and library builds are possible. This command refits the deployed predictor. The exploratory holdout results are provided separately as a per-window audit table.
