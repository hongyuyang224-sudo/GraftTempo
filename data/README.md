# GraftTempo data

GraftTempo screens for growth recovery after grafting. A label of 1 means an expanding leaf met the recorded daily area growth criterion. A 0 means it had yet to meet that criterion. The original records lack continuous areas and the exact threshold. Missing labels are excluded from the negative class. **Likely Healed** and **Likely Unhealed** are screening prompts. Vascular connectivity and survival were not the targets.

## Source files

The [raw directory](raw/) contains the individual Excel workbooks in their original internal folder structure. File names and event descriptions preserve the original language. Use a ZIP reader with UTF-8 support.

| Archive | Contents |
|---|---|
| [collection.zip](raw/collection.zip) | 1,859 source workbooks from the primary collection |
| [collection_2.zip](raw/collection_2.zip) | 392 additional source workbooks |
| [12.6-ck1.zip](raw/12.6-ck1.zip) | 210 source workbooks in the 12.6 supplemental control group |
| [labels.zip](raw/labels.zip) | Original 259 labelled workbook copies. The folder after the treatment code gives the reference label. |

For public distribution the first three archives were repacked to omit plot images, photographs and an Office lock file. Author metadata, absolute local paths and printer settings were cleared. The worksheet XML in all 2,461 workbooks was compared byte for byte with the source. The label archive is unchanged. Ancillary study summaries from the two legacy spreadsheets are available as [chlorophyll.csv](chlorophyll.csv) and [capacitance.csv](capacitance.csv). Neither is a model input.

## Traceability

[index.json](index.json) records archive digests, the 103 plant trajectories, 1,237 plant-day records, 11 records set aside for review and auxiliary analysis workbooks. For each recording, use `source` and `path` to locate its archive and member. The `file_sha256` identifies the distributed workbook. The pre-cleanup digest `original_sha256` links filtered recordings to unchanged label files. The original ZIP digests are in `original_archives`.

- [daily.csv](daily.csv) has 1,214 filtered plant-days. `plant` combines source batch, treatment code and local identifier. CK denotes controls and DC denotes electrical stimulation. `day` is relative to grafting, with day 0 the graft date. Negative days are excluded from predictions. `n` is the filtered sample count. `median` is the input in arbitrary units (a.u.), computed after taking absolute values sample by sample. `first` and `last` are half-session medians. `raw` is the absolute raw median for comparison. `day_label` contains 0 or 1 when a leaf reference is available.
- 1,234 plant-days have raw files, including 1,211 with a filtered counterpart. Removing zero samples reproduced the paired filtered series except for 12.6/ck1/3 on day 9. The filtered workbook is authoritative for this release.
- [windows.csv](windows.csv) contains 528 complete seven-day windows. Columns `v0` through `v6` run oldest to newest and `day` is the endpoint. Missing days break continuity. Events override leaf labels on the event day. Later windows are excluded. Targets are blank for unlabelled windows (417), 0 for negative (14), 1 for positive (91) and 2 for event review (6).
- [holdout.csv](holdout.csv) joins by zero-based `index` to the same windows. `seven`, `six_or_seven` and `with_carry` are the recorded binary screens. Evaluate these columns only for targets 0 and 1. For the four operational outcomes, apply `review` first, then `seven`, then `six_or_seven` or `with_carry` for retests. Otherwise report Likely Unhealed. For target 2 use only the separate `review` flag. The holdout file covers the 105 regular labelled and six event-day windows. The [study summary](../README.md#evidence-and-limitations) also reports the archived aggregate flag count for unlabelled windows and comparator results. These are outside the scope of this CSV.

Run `python tests/check_data.py` from the repository root to verify the archives, labels, filtered medians, window construction and reported screening counts.
