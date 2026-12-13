# Intent: 0002-files-into-one-pdf

Status: draft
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

Ideas from the mockup (https://claude.ai/artifact/3WA6m9aetTCQ4Ec2MumU6y), to settle in the
spec. None of these is promised by this intent:
- Sort names in natural order, so `Scan 2` comes before `Scan 10`.
- Warn about a gap in numbered names (for example, no `Scan 9`).
- Mark images that look low-resolution.
- Rotate or remove a file from its row.
- Page size: A4, or the size of each image.
- The button reads "Combine N files & download"; "Save as" stays.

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
