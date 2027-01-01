# Intent: 0011-local-ml

Status: approved
*Approved by Natu on 2027-01-01, in the project thread.*
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-23

*Drafted by an agent from issue 14 and the owner's request of 2026-12-23 ("no-code
classification and regression in the browser"). Built ahead at the owner's request, merged in
PR 20 on 2026-12-31, and approved afterwards.*

## Problem
People have tables where the answer is known for some rows and wanted for others: which customers
left, which invoices were paid late, what a house sold for. Learning from such a table today means
Python, or uploading customer, staff or finance data to someone's service. The data is often the
kind that shouldn't be uploaded, so running locally is the main point.

## Outcome
- On `learn.html`, someone opens a CSV, Excel, Parquet or JSON file and picks the column to
  predict. blobsmash suggests a category or a number, and they can override it.
- Columns that can't help (IDs, free text, constants) are left out for them, each with a reason,
  and can be put back.
- They train, watch progress, and can cancel. The page stays responsive.
- They see how good the guesses are on rows the model never saw, in plain words and always next to
  a simple guess: accuracy, F1 and a confusion matrix, or average miss and R².
- They see which columns matter most.
- They open a second file and download it with a prediction column added.
- They are warned about what makes such results misleading: a column that gives the answer away,
  little data, one-sided answers, too many answers.
- It is the third task on the home page, between Match and Combine, and marked optional. People who
  never open it download nothing for it.
- Nothing leaves the browser, the CSP is unchanged, and it works offline after the first use.
- Comfortable up to a few hundred thousand rows; larger files are sampled, with a visible note.

## Out of scope
- Saving a trained model, or sharing one (the issue lists it as "optional later").
- Choosing algorithms or tuning settings by hand; deep learning; text and image models.
- Forecasting a time series, and probabilities anyone should act on without checking.

## Constraints
- AGENTS.md: files never leave the browser, no CDN, heavy work in workers, few dependencies, works
  offline. GitHub Pages sends no COOP/COEP headers, so there are no threads.
- Reuses the Filter rows engine through its public methods, unchanged.
