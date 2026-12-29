# Evaluation: design

Phase 4, part 3. Implements PRD section 8 and SDD 12.

## Intent

Know how accurately invoices are read and problems are found, and what each invoice costs, before
choosing the default model or changing the prompt.

## Approach

| Approach | Trade-off |
|---|---|
| **Run each file through the same reading and checking code, without the database or server (chosen)** | Fast and repeatable; does not exercise upload or approval, which the tests already cover |
| Upload every file to a running app and read the results back | Closer to real use, but slow, needs sign-in and a fresh database per run, and earlier invoices change later results |

## Data set

A script in `eval/` writes the PDFs and their ground truth (field values and expected anomalies)
from a fixed random seed, so every run produces the same set.

- 60 invoices in 5 layouts that differ in where fields sit, their labels, date and amount formats.
- Clean invoices (about a third), every anomaly code at least twice, scans, and invoices whose text
  tries to give the model instructions.
- Each case states what its checks need: the purchase order, receipts, what was already approved and
  whether the number is a duplicate. Cases do not affect each other.
- 30% is held out, spread across layouts and kinds. It is not looked at while tuning the prompt.

## Run

`pnpm eval` uses the model settings in `.env` and accepts `--model` to name one. It applies the
application's prompt, parsing and retry rules. It is run by hand, never in CI, and costs real money:
about US$0.20 on `deepseek-flash` and US$0.60 on `deepseek-v4-pro` for one full run, estimated from
SDD 5.4 and not yet measured.

## Metrics

As PRD section 8: field accuracy, total accuracy, anomaly detection rate, false positive rate by
anomaly and by invoice, average cost per invoice. Scans never call the model and are left out of
field and total accuracy. Tuning and held-out sets are reported separately. No pass thresholds.

A file that cannot be read after the retries counts as every field wrong.

## Report

Each run has its own folder in `data/eval/` (not committed) with the invoices, their ground truth
and the raw answers, written as they arrive. It writes a summary to
`docs/evaluation/<model>.md`: the metrics, the fields and anomalies that failed, the date and the
model. The summary also counts files that could not be read and good invoices the model sent to
review, and prices every call at peak rates so that runs can be compared. A run that cannot continue
(key, balance, address, or the service down) stops and writes no report. The summary is committed. It says that the invoices are generated, so real ones will score
lower.

Choosing the default model and tuning the prompt follow from the first reports and are not part of
this work.

## Tests

With a fake model: the data set is the same on every run, covers every anomaly and keeps 30% out;
each metric on hand-made results; a full run produces a report. The ground truth is checked by
feeding it to the verification rules: they must report exactly the expected anomalies.
