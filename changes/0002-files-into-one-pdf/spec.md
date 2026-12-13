# Spec: 0002-files-into-one-pdf

Status: approved
Risk: routine
<!-- draft -> approved (a human sets this here AND in intent.md; if sdlc.toml turns the lock on, they also run `python scripts/gate.py lock 0002-files-into-one-pdf`) -> done -->
<!-- Risk: routine (the engineer approves) or higher (a tech lead approves). See AGENTS.md. -->

The intent's mockup ideas are settled here. Each one below is in this change unless the owner
strikes it when approving; the open questions at the end list what is left out on purpose.

## Behaviour

### The tile
1. The first tile of the kind picker reads **Files** with *into one PDF* under it. Its value
   stays `pdf`, so `blobsmash.com/#pdf` still opens it. CSVs and Excel are unchanged.
2. The noun for this kind is "files" (`KIND_NAMES.pdf`), so the drop zone reads **Choose
   files**, then **Add more files**, and the short-list button reads "Add at least 2 files".
3. The file picker for this kind offers PDFs, JPEG (`.jpg`, `.jpeg`), PNG and HEIC
   (`.heic`, `.heif`) (`acceptFor('pdf')`). `kindOf` sorts those files into this kind, by
   extension first and then by type (`image/jpeg`, `image/png`, `image/heic`, `image/heif`).
   Other images (GIF, WebP and so on) are turned away with a note, as other files are today.

### Reading a file
4. `inspectPdf` in `src/pdf/core.ts` tells a file's format from its first bytes, not its
   name. A JPEG or PNG comes back as `{ ok: true, pageCount: 1, wasEncrypted: false, image }`,
   where `image` gives its `format` (`'jpeg'` or `'png'`) and its upright `width` and `height`
   in pixels. PDFs come back as today, without `image`.
5. A JPEG's EXIF orientation is honoured: a photo stored sideways with an orientation tag
   reports, and later prints, the way it is meant to be seen.
6. HEIC is decoded by the browser itself where it can (the worker turns it into a PNG before
   the core sees it). No decoder library is added. Where the browser can't, the core gets the
   HEIC bytes and answers `{ ok: false, reason: 'heic-unsupported' }`, and the row reads
   "This browser can't open HEIC photos. Save it as a JPEG and add it again."

### The list
7. A batch of files added together is put in natural name order (`naturalCompare` in
   `src/files.ts`): `Scan 2` before `Scan 10`, case ignored. The batch goes after the files
   already in the list; rows already there don't move. Drag to reorder works as today.
8. When the names in the list are numbered and a number is missing, a warning sits under the
   list header, for example "No file numbered 9 between Scan 8.jpg and Scan 10.jpg."
   (`numberingGaps` in `src/files.ts`). Names count as one series when the text before and
   after the last number in the name, without the extension, is the same; leading zeros are
   ignored. A series of one is not checked. The warning only informs; it doesn't block.
9. An image row shows a thumbnail of the image, its name, "1 page" and its size. It has a
   rotate button (a quarter turn clockwise each press) and the remove button. It has no
   password, page-preview or damaged-file controls.
10. An image is marked **low quality** when, printed on A4, it would come out under 150 pixels
    per inch: its shorter side is under 1240 pixels or its longer side under 1754
    (`isLowResolution` in `src/files.ts`). The mark only informs.
11. PDF rows keep their password, page-preview and damaged-file controls, unchanged.

### Combining
12. The sticky action bar has **Save as** (name, `.pdf`) as today, a **Page size** choice of
    **A4** (the default) or **Image size**, and the button **Combine N files & download**
    (`combineLabel('pdf', n)` in `src/kinds.ts`; CSV and Excel keep their wording).
13. `mergePdfs(sources, onProgress, { pageSize })` puts files in list order. A PDF adds all its
    pages unchanged, whatever the page size choice. An image adds one page:
    - **A4:** an A4 page (595.28 × 841.89 points), portrait or landscape to match the image
      as it will be shown, with the image scaled to fit and centred, keeping its proportions.
    - **Image size:** a page the size of the image at 96 pixels per inch (one pixel is 0.75
      points).
14. A source's `rotation` (0, 90, 180 or 270, clockwise) turns that image before it is placed,
    on top of its EXIF orientation. Rotation is offered for images only.
15. Nothing leaves the browser: images are read and embedded in the PDF worker, as PDFs are.

## Edge cases
- A file named `.jpg` that is really a PNG (or the other way round) is read by its content.
- A file named like an image whose bytes are neither JPEG, PNG nor HEIC: the row says it isn't
  a readable image (`reason: 'not-pdf'`, worded for images), as for a broken PDF today.
- A one-row list still needs a second file, as today ("Add at least 2 files").
- Names with no number, or numbers in different series (`Scan 3` and `Page 5`), raise no gap
  warning.
- A very large photo (for example 4032 × 3024) is scaled down onto A4; on Image size it makes
  a large page, which is what the person chose.
- Rotating a row twice and then twice more brings it back to 0.

## Acceptance tests
Each one maps to a test in `tests/acceptance/0002-files-into-one-pdf/`. Rows 16 and 17 are
UI-only and are checked by hand in review, with screenshots in the build PR.

| # | Given / when / then | Test |
|---|---|---|
| 1 | Given JPEG, PNG and HEIC names or types, when `kindOf` runs, then each is the `pdf` kind | `kinds.test.ts` › files of the Files kind |
| 2 | Given the `pdf` kind, then the picker offers PDFs and these images, and not CSV | `kinds.test.ts` › picker offers PDFs and images |
| 3 | Given GIF and WebP files, when `kindOf` runs, then they belong to no kind | `kinds.test.ts` › other images are turned away |
| 4 | The noun is "files" and the button reads "Combine 3 files & download"; CSV and Excel keep theirs | `kinds.test.ts` › wording |
| 5 | `index.html` shows the first tile as Files *into one PDF*, value `pdf` | `kinds.test.ts` › the first tile |
| 6 | Given a JPEG, when inspected, then one page with its format, width and height | `images.test.ts` › inspects a JPEG |
| 7 | Given a PNG named `.jpg`, when inspected, then it is read as a PNG | `images.test.ts` › reads by content |
| 8 | Given a sideways JPEG with EXIF orientation 6, then it reports portrait size | `images.test.ts` › honours EXIF orientation |
| 9 | Given HEIC bytes, when inspected, then `heic-unsupported` | `images.test.ts` › HEIC the browser couldn't decode |
| 10 | Given a PDF, a landscape JPEG and a PNG, when merged on A4, then pages in order: the PDF's pages, then landscape A4, then A4 | `images.test.ts` › A4 pages in list order |
| 11 | Given images merged on Image size, then each page is the image's size at 96 ppi, EXIF orientation applied | `images.test.ts` › image-size pages |
| 12 | Given rotation 90 on a landscape image, then its page is portrait | `images.test.ts` › rotation |
| 13 | Given `Scan 10`, `Scan 2`, `scan 1`, when sorted with `naturalCompare`, then 1, 2, 10 | `files.test.ts` › natural order |
| 14 | Given `Scan 1`…`Scan 11` without `Scan 9`, then one gap, 9, between Scan 8 and Scan 10; leading zeros and other series handled | `files.test.ts` › numbering gaps |
| 15 | Given an image 1000 × 800, then low quality; 2480 × 3508, then not | `files.test.ts` › low quality |
| 16 | Image rows show thumbnail, "1 page", size, rotate and remove; the gap warning and low-quality mark show | Manual check in review |
| 17 | The action bar shows Save as, Page size (A4 default) and the Combine button, in today's design | Manual check in review |

## Open questions
- **HEIC in other browsers.** This spec adds no decoder, so HEIC works only where the browser
  can decode it (Safari today). A decoder library would make it work everywhere at the cost of
  a new dependency of about 1 to 3 MB; its exact size would be measured before proposing it.
- **One image alone.** Should a single image be turnable into a PDF? This spec keeps today's
  rule of at least 2 files.
- **Picking pages from a PDF** is left for a later change.
- **Opening images from the installed app.** The web app manifest's file handlers stay
  PDF-only in this change.
- **Page margins on A4.** The image fills the page edge to edge, scaled to fit. A white margin
  is easy to add if wanted.
