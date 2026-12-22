# GraftTempo

[**Open the English predictor**](https://hongyuyang224-sudo.github.io/GraftTempo/) · [Frozen weights](weights/grafttempo.json) · [Raw recordings and labels](data/raw/) · [Data guide](data/README.md)

GraftTempo uses daily electrical signals from one grafted seedling to screen for leaf area growth. The output helps prioritize leaf measurements and checks of the plant and sensor. Leaf area growth is an indirect marker of recovery. Vascular reconnection and graft survival require separate observations.

## Model architecture

<a href="figures/GraftTempo_architecture.svg"><img src="figures/GraftTempo_architecture.svg" width="100%" alt="GraftTempo combines a seven-day anomaly screen and growth classifier with a six-day convolutional ensemble. The highlighted decision path leads to a retest."></a>

In this example, the six-day ensemble triggers a **retest** (+0.181). The seven-day growth score (−1.577) and the anomaly score (−1.019) both fall below zero. The example uses the frozen model fitted on all available training data.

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
print(result["verdict"])  # Growth signal detected
```

### Interpreting the output

| Available readings | Computation | Interpretation |
|---|---|---|
| 6 | Five contrastively trained 1D CNNs, PCA and RBF SVMs | Early retest prompt only. No anomaly check or carryover. |
| 7 | Seven-day logistic regression plus the six-day ensemble and an independent anomaly SVM | Review takes priority. Otherwise a positive seven-day screen suggests growth. A six-day-only trigger suggests retesting. |
| 8 | Compare the current and preceding seven-day windows | A preceding trigger can prompt one retest if its anomaly screen was clear and both current growth scores are negative. Carryover never propagates twice. |

Scores trigger at zero or above and are uncalibrated decision margins. `verdict_code` is the final decision. The legacy code `healed_7d` means a positive leaf area growth screen. The `carry_used` flag records eligibility before the current anomaly override. Bayesian online change-point detection (BOCPD), segmented trend and decline indicators are auxiliary diagnostics.

## Evidence and limitations

The study contains **103 trajectories across seven batches**. Only 22 trajectories in two batches have daily leaf area labels. Some windows overlap by six days. Different identifiers for two control seedlings may refer to the same physical source. Both were kept in the same batch.

Exploratory results from [held-out batches](data/holdout.csv) on 105 overlapping leaf-labelled windows, before anomaly review, count retests as positive.

| Rule | Growth windows detected | Negative windows flagged | Balanced accuracy |
|---|---:|---:|---:|
| Seven-day screen | 67 / 91 | 1 / 14 | 83.2% |
| Plus six-day retest | 80 / 91 | 2 / 14 | 86.8% |
| Plus one carryover | 88 / 91 | 2 / 14 | 91.2% |

The separate anomaly check flagged 5 of 6 evaluable events on the event day and 8 of 91 growth-positive windows. One additional event lacked an event-day recording. The 91.2% figure evaluates the binary screening rule before anomaly review. All labelled negative windows ended on days 6 or 7. Later false positives and reversals in growth status remain uncertain.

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

The refit uses 417 unlabelled windows for contrastive training and 36 supervised reference windows (14 negative and the first positive per labelled trajectory) for the growth classifiers. The anomaly SVM uses all 111 labelled or event windows. The output goes to `build/refit.json` and is compared with the frozen scores across 528 seven-day windows. Differences across machine and library builds are possible. This command refits the deployed predictor. The exploratory holdout results are provided separately as a per-window audit table.
