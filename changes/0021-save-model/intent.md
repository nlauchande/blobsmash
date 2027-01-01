# Intent: 0021-save-model

Status: approved
*Approved by Natu on 2027-01-01, in the project chat, with all the open proposals.*
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2027-01-01

## Problem
Predict a column forgets its model when the tab closes. Someone who fills in a new customer file every
month has to find last year's file, choose the same column and settings, and train again. If anything
differs, so do the guesses. A colleague without the training file can't do it at all.

This is step 2 of the local ML plan Natu approved on 1 January 2027, and item 6 of issue 14.

## Outcome
- After training, one button saves the model as a small file on the person's own device.
- Opening that file goes straight to filling in another file, with no training and no training data.
- The guesses are exactly those the model gave before it was saved.
- Before saving, the page shows which values from the data end up inside the file.
- When a model is opened, its score, age and training file name are in view.

## Out of scope
- Keeping models inside the browser, a list of models, and sharing by link.
- Training an opened model further, or joining two models.
- Reading models made by other tools, and exporting to their formats.

## Constraints
Files never leave the browser. No new dependency, no request to another site, no change to the
Content-Security-Policy. Offline use keeps working. Approved acceptance tests stay unchanged.
