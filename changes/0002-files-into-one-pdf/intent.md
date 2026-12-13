# Intent: 0002-files-into-one-pdf

Status: approved
<!-- draft -> approved: a human approves the intent and the spec together. -->
**Owner (human):** @nlauchande
**Date:** 2026-12-13

## Problem
blobsmash only combines PDFs with PDFs. A common job is a pile of scans or phone photos
(say, visa documents saved as `Scan 1.jpg` … `Scan 11.jpg`) that has to become one PDF,
sometimes together with PDFs you already have. Today that means another tool, often one that
uploads the files. It is for anyone who needs to hand in a set of documents as one PDF.

## Outcome
- The kind picker's PDFs tile becomes **Files** *into one PDF*. It takes PDFs and images
  (JPEG, PNG and HEIC) in one list, in any mix.
- Each image becomes one page of the PDF, in its place in the list. PDFs keep all their pages,
  as they do today.
- The CSVs and Excel tiles do not change.
- The current design stays: the kind picker, the drop zone, the file list with drag to
  reorder, and the sticky action bar. Wording talks about "files", not "scans".
- Everything still happens in the browser and nothing is uploaded.

## UI
The screen keeps today's layout and look, top to bottom. Items marked *(option)* come from the
mockup (https://claude.ai/artifact/3WA6m9aetTCQ4Ec2MumU6y) and are to be settled in the spec;
this intent does not promise them.

```text
  Smash your files into one.
 ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐
 │ (•) Files        │  │ ( ) CSVs         │  │ ( ) Excel        │
 │     into one PDF │  │     into one CSV │  │ into one workbook│
 └──────────────────┘  └──────────────────┘  └──────────────────┘
 ┌─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐
 │                       [ Choose files ]                       │
 │              or drop them anywhere on this page              │
 └─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘
 10 files · 12 pages · 8.4 MB                           Clear all
 ! No file numbered 9 between Scan 8 and Scan 10.        (option)
 ┌──────────────────────────────────────────────────────────────┐
 │ ⋮⋮  1  [img]  Scan 1.jpg                1 page · 1.2 MB  ↻ ✕ │
 │ ⋮⋮  2  [img]  Scan 2.jpg  low quality   1 page · 90 KB   ↻ ✕ │
 │ ⋮⋮  3  [pdf]  Passport.pdf  ▸ pages    2 pages · 640 KB    ✕ │
 │ …                                                            │
 └──────────────────────────────────────────────────────────────┘
 ┌──────────────────────────────────────────────────────────────┐
 │ Save as [ visa-documents ].pdf    Page size [ A4 ▾ ]         │
 │                              [ Combine 10 files & download ] │
 └──────────────────────────────────────────────────────────────┘
```

1. **Kind picker:** three tiles, as today. The first reads **Files** with *into one PDF*
   under it, then CSVs and Excel, unchanged.
2. **Drop zone:** a **Choose files** button and the hint "or drop them anywhere on this page".
   The file picker offers PDFs and images.
3. **List header:** how many files, pages and bytes, and **Clear all**, as today. A warning
   for a gap in numbered names (no `Scan 9`) sits under it *(option)*.
4. **File rows:** drag grip, position number, thumbnail, name, then pages and size, as today.
   An image row shows "1 page". Each row can be removed. Rotate a row *(option)*, and a
   "low quality" badge on images that look low-resolution *(option)*. PDF rows keep their
   password, page-preview and damaged-file controls, subject to the open question below.
5. **Order:** files land in the order they were added, or in natural name order, so `Scan 2`
   comes before `Scan 10` *(option)*. Drag to reorder as today.
6. **Sticky action bar:** **Save as** name with `.pdf`, as today. A page size choice, A4 or
   the size of each image *(option)*. The button reads **Combine N files & download**
   *(option; today it reads "Merge & download")*.
7. **Empty and short states:** with no files, only the kind picker and drop zone show, as
   today. With one file, the button is disabled and reads "Add at least 2 files", in line with
   today's "Add at least 2 PDFs". Whether one image alone can be turned into a PDF is for the
   spec.

## Out of scope
- Other image formats (GIF, WebP, TIFF and so on) and other output formats.
- Editing images beyond rotating them (no cropping, filters or compression controls).
- Reading text from scans (OCR).
- The CSV and Excel kinds.

## Constraints
- Files never leave the browser. The Content-Security-Policy in `vite.config.ts` does not
  change, and image work runs in a Web Worker, like PDF work does now.
- pdf-lib embeds JPEG and PNG directly. HEIC needs a decoder in browsers other than Safari,
  which would be a new dependency: the spec must give its build size and reason, or drop HEIC.
- Anything new at run time is precached, so it still works offline.
- Links like `blobsmash.com/#pdf` keep opening the merged tile.

## Open questions
- PDFs and images now share one tile. Which PDF-only behaviours stay, and how do they show for
  images? Today a PDF row can be unlocked with a password, expanded to preview its pages, and
  merged in part when it is damaged. Should this change also add picking pages from a PDF, or
  leave that for later?
- Should the installed app also open images from the file manager, as it does PDFs now?
