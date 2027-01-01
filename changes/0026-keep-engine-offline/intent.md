# Intent: 0026-keep-engine-offline

Status: draft
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2027-01-01

## Problem
The site says that Find rows and Match two files work offline once you have opened a file in one of them. In two
cases they don't, and the person only finds out when they have no connection:

1. **After every new version of the site.** Loading a new version throws away the kept query engine. Offline
   use is lost until the person next opens a file online.
2. **A file opened in the first moments of a first visit.** While the site is still being saved for offline use,
   the engine is used but not kept (bug 4 of the browser report, change 0013).

Predict a column and Find odd rows use the same engine.

## Outcome
Once someone has opened a file, files of that kind keep opening offline, including after a new version of the site.

## Out of scope
- Downloading the engine for people who have never opened a file.
- The other open bugs in the browser report (PDF previews, the "Show query" box).

## Constraints
No new dependency, no request to another site and no change to the Content-Security-Policy. Nobody downloads
the engine a second time because of a new version, unless the engine itself changed and they use it again.
