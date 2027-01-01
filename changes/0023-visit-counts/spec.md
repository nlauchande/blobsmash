# Spec: 0023-visit-counts

Status: draft
Risk: higher
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0023-visit-counts`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

## Options
| | What Natu learns | The promise | Work |
|---|---|---|---|
| **A. Google Search Console only** | Google searches that showed the site, and clicks from them. Not tool use or other sources | Stays word for word. The site doesn't change | Natu adds one DNS record |
| **B. Cloudflare's own traffic numbers** | Requests and visitor addresses, bots included. Not tool use: returning visitors load pages from their own browser's copy | "No analytics" stays true of the page, but visits are counted on the way to it | Natu turns on Cloudflare's proxy. Its effect on GitHub's certificate renewal needs checking first |
| **C. GoatCounter, called by our own code (recommended)** | Page visits, results per tool, referring sites, countries | "No analytics" goes. The browser lets the page contact one other address | This change, and Natu creates the counter |
| **D. C, but only for people who say yes** | The same, from the few who agree, so totals mean little | Holds until someone agrees | C plus a question on the page |

C is recommended because only C and D show which tools are used, and D's numbers would be too partial to act
on. **If keeping "no analytics" matters more, choose A**: it needs none of what follows. A also works beside C.

## Decisions (for option C)
| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | Counter | GoatCounter, hosted at goatcounter.com | Free for a small site, open source, no cookies, and it says it doesn't store IP addresses. Natu is reported to use it on another site |
| D2 | Its script | Not used. A small file of ours, `src/count.ts`, sends the count | `script-src 'self'` stays, so GoatCounter can't run code on the page |
| D3 | Security policy | `connect-src 'self'` gains one exact address, `https://blobsmash.goatcounter.com/count`. Nothing else changes | The narrowest opening that works |
| D4 | What is sent | Only names from a fixed list in the code, and the referring site's host name | Text from a file or from the page's address can't get in |
| D5 | Turning it off | A "Don't count me" button in every footer, kept in this browser. Browsers that send Global Privacy Control or Do Not Track are never counted | Cheap, and fits what blobsmash stands for |

**What D3 costs.** Today the browser guarantees that a file has nowhere to go. After this, the browser allows
one address but doesn't check what is sent there. That part rests on our code, its tests, and anyone
looking at the network tab. The new wording doesn't claim more than that.

## What is counted
| Name sent | When |
|---|---|
| `home`, `filter`, `match`, `learn`, `odd`, `combine` | The page is opened |
| `result-filter`, `result-match`, `result-learn`, `result-odd`, `result-combine` | The first result downloaded from that page since it was opened |

With a page visit goes the host name of the site that linked here, such as `news.ycombinator.com`, never the
full address.

Any request also carries the visitor's IP address and browser name. GoatCounter's
[privacy page](https://goatcounter.com/privacy) says it uses them for totals by country, browser and system,
keeps them in memory for up to 8 hours to tell repeat visits apart, and doesn't store the address.

**Never sent:** file names, contents, column names, sizes, types or row counts; conditions, settings or results;
error messages; page titles; anything after `?` or `#` in the address.

## Behaviour
1. On blobsmash.com, opening a page sends one count, after the page is ready. The first download of a result
   sends one more. A saved model (0021) isn't a result and isn't counted.
2. The request carries no cookies and no page address, and its answer is never read.
3. Each footer says "Visits are counted, files never are.", with a link to "What is counted" in the README and the
   "Don't count me" button. Once pressed, it says "You aren't counted" and offers "Count me again".

## Edge cases
- **Offline:** nothing is sent, and nothing is saved to send later.
- **Blocked by an ad blocker, or the counter is down:** no message, no retry, no delay. These visits are
  missing from the numbers, so read them as a minimum.
- **Opened offline-first:** a returning visitor's page comes from the browser's own copy. It still counts when
  there is a connection.
- **An old copy of the site:** it keeps its old wording and old policy together, and counts nothing, until updated.
- **Any other address** (localhost, previews, someone else's copy): nothing is sent.
- **Browser storage is blocked:** the button works until the page is closed.

## New wording
Written against the home page in PR 34. These are all the places found in the site, README and repo rules, up to
PR 36.

| Where | Now | New |
|---|---|---|
| `index.html`, "Turn off your wifi" | "No account, no cookies, no analytics." | "No account, no cookies. Visits are counted, files never are." |
| `combine.html`, "Private by design" | "No uploads, no accounts, no cookies, no analytics." | "No uploads, no accounts, no cookies. Visits are counted, files never are." |
| `combine.html`, "Check it yourself" | "The page is locked down so it can only fetch its own code from this site." | "The page is locked down: it can only fetch its own code from this site and send a count to one address, blobsmash.goatcounter.com." |
| README, "Privacy-preserving" | "No uploads, accounts, cookies or analytics, and your files are never stored." | "No uploads, accounts or cookies, and your files are never stored. Visits are counted ([what is counted](#what-is-counted))." |
| README, policy bullet | "(`connect-src 'self'`, `form-action 'none'`), so the browser itself refuses to let the page contact any other server." | "(`connect-src`, `form-action 'none'`), so the browser itself refuses to let the page contact any server but this site and the visit counter." |
| README, network tab bullet | "the only requests are for the site's own code, and your files never appear." | "the only requests are for the site's own code and the visit counts, and your files never appear." |
| README, new section | None | "What is counted": the tables and the "never sent" list above |
| `AGENTS.md`, first blobsmash rule | "No uploads, no backend, no analytics, no third-party requests. The built page's Content-Security-Policy in `vite.config.ts` (`connect-src 'self'`) must not be loosened." | "No uploads, no backend, and no third-party requests except the visit counts in `src/count.ts`, which send only names from its fixed list. The built page's Content-Security-Policy in `vite.config.ts` must not be loosened further." |
| `vite.config.ts`, comment on the policy | "may only talk to its own origin, so file contents have nowhere else to go" | "may only talk to its own origin and the visit counter (src/count.ts)" |

These stay, because they remain true: "Nothing is uploaded", "There is no server to receive your files", "The
page can only load its own code", "Turn off your wifi. It still works." and the demo's "No uploads. No accounts."

## Approved tests that must change
Approving this spec approves these edits and no others. Both tests require today's policy:

| Test | Edit |
|---|---|
| `0003-demo-video/demo.test.ts`, "CSP: unchanged, own origin only" | Expect `connect-src` to be `'self'` and the counter's address |
| `0005-filter-rows/pages.test.ts`, "still only lets the page talk to its own origin" | The same, and allow that one address in `vite.config.ts` |

## Acceptance tests
Rows 1 to 6 map to tests in `tests/acceptance/0023-visit-counts/`. Rows 7 to 10 need a browser, so
`changes/0023-visit-counts/check.cjs` will check them on the built site, with a stand-in for the counter.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given any page or result, then the request has only a name from the list, the event mark and the referring host | `count.test.ts` |
| 2 | Given a referring address with a path and a search, then only its host name is sent; none for our own pages | `count.test.ts` |
| 3 | Given another host, offline, turned off, or a browser privacy signal, then nothing is counted | `count.test.ts` |
| 4 | Given the security policy, then `connect-src` is this site and the one address, and `script-src` is unchanged | `wording.test.ts` |
| 5 | Given the pages, README and AGENTS.md, then no old claim is left and the new ones are there | `wording.test.ts` |
| 6 | Given every page, then its footer has the line, the link and the button | `wording.test.ts` |
| 7 | Given a file used in each tool up to a download, then the counter gets one visit and one result, and no text from the file | `check.cjs` counts |
| 8 | Given the counter is blocked or never answers, then each tool still gives its result and shows no error | `check.cjs` blocked |
| 9 | Given "Don't count me" is pressed, when any page is opened, then nothing is sent | `check.cjs` off |
| 10 | Given the network is off, then the tools work, and nothing is sent once it is back until a page is opened | `check.cjs` offline |

## Steps only Natu can do
1. Create the counter at [goatcounter.com](https://www.goatcounter.com/), with the code `blobsmash`. Whether that
   code is free hasn't been checked. Another code changes the address above and nothing else.
2. In its settings, leave "individual pageviews" off, as it is by default.
3. After the merge, open the site once and check that the visit shows.

## Open questions
- **A second approver.** The repo's rules ask for a tech lead or second human on higher-risk changes. Proposed:
  Natu approves as the only maintainer, and the PR says so.
- **Consent banner.** None is planned. GoatCounter's author
  [thinks](https://www.goatcounter.com/gdpr) one is probably not needed, and says they are not a lawyer.
- **Order.** Build after PRs 33 to 36 are merged, because this edits the same pages.
