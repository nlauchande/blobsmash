# Spec: 0025-help-pages

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0025-help-pages`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

## Decisions
| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | Where the words live | The Markdown files in `docs/help/` stay the only source. The build turns them into pages | One text to keep right. Correcting a guide stays a docs-only change |
| D2 | How they are turned into pages | `marked`, used only while building | It is not sent to visitors. The pages need no JavaScript of their own beyond the site's offline support |
| D3 | Addresses | `help.html`, then `help-find-rows.html` and so on | Flat names, like the tool pages, so relative links and the service worker keep working |
| D4 | Clips | Seven: one per tool, and three for Match two files, which does three jobs. 35 seconds and 1 MB at most each | One job per clip, so people can go straight to theirs. The sample clip (reconcile) is 30 seconds and 0.6 MB |
| D5 | Sound | None. The steps are written in the picture | They work at a desk with the sound off, and can be recorded again by a script when the look changes. The narrated demo stays the introduction |
| D6 | Playing | Only when someone presses play. Never in a loop or by itself | Movement beside instructions makes them harder to read, and a clip should not use data nobody asked to use |
| D7 | The words stay complete without the clip | Yes | Clips don't play offline, can't be searched, and can't be read by a screen reader |
| D8 | Offline | Pages, sample files and still pictures are kept. Clips are not | As for the home page demo (0003) |

## Behaviour
1. **Help pages:** the start page and one page per guide, with the site's header, footer, colours and fonts.
   Each guide starts with its title, one line on what the tool does, a button that opens the tool, and its
   clip. A list of all guides is at the side on a wide screen and at the end on a phone.
2. **Match two files:** each of the three jobs has its clip under its own heading.
3. **Sample files:** clicking one downloads it from the site.
4. **Getting there:** "Help" is in the header of every page. Each tool page also has "How to use this tool",
   next to "← All tasks", which opens that tool's guide in a new tab so an open file isn't lost.
5. **Recording:** a script records all clips from the built site and the sample files, so they can be made
   again in a few minutes after a change to the look.

## Edge cases
- Offline, or the clip can't load: its still picture shows, with "This clip needs a connection."
- JavaScript is off: the pages can still be read.
- A guide links to a heading or file that doesn't exist: the build stops and says which.
- HTML typed in a guide is shown as text, never run.
- A guide says something the tools no longer do: `check.cjs` runs each example and compares the numbers in
  the guides with what the pages show.

## Acceptance tests
Rows 1 to 6 map to tests in `tests/acceptance/0025-help-pages/`. Rows 7 to 10 need a browser, so
`changes/0025-help-pages/check.cjs` will check them on the built site.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given the guides, then each becomes one page with its own title, and the start page is `help.html` | `guides.test.ts` |
| 2 | Given links between guides and to blobsmash.com, then they point to pages of this site, and none ends in `.md` | `guides.test.ts` |
| 3 | Given a link to a missing heading or file, then making the pages fails and names it | `guides.test.ts` |
| 4 | Given HTML in a guide, then it is shown as text | `guides.test.ts` |
| 5 | Given every page of the site, then it links to Help, and each tool to its own guide in a new tab | `links.test.ts` |
| 6 | Given the seven clips, then each is 1 MB or less, has a still picture, and its page loads nothing of it until play | `clips.test.ts` |
| 7 | Given each example in the guides, when it is followed on the site, then the numbers are those in the guide | `check.cjs` examples |
| 8 | Given one visit to the site, when the network is off, then every help page and sample file opens | `check.cjs` offline |
| 9 | Given any help page in light, dark and at 390 px, then no request leaves the site and nothing scrolls sideways | `check.cjs` pages |
| 10 | Given any help page, then it has the site's Content-Security-Policy | `check.cjs` pages |

## Open questions
- **Visit counts (0023).** If Natu chooses to count visits, "no analytics" in `privacy-and-offline.md` changes
  with it.
- **Size of the repository.** The clips add about 4 MB, and about as much each time they are recorded again.
