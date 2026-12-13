# Test fixtures

Encrypted PDFs, written by [pypdf](https://pypdf.readthedocs.io/) rather than
by the library under test, so decryption is checked against an independent
implementation. Each has two pages whose content draws the labels `E1` and
`E2`.

| File | Cipher | Password to open | Owner password |
| --- | --- | --- | --- |
| `rc4-128.pdf` | RC4, 128-bit | `secret` | `owner` |
| `aes-128.pdf` | AES, 128-bit | `secret` | `owner` |
| `aes-256.pdf` | AES, 256-bit | `secret` | `owner` |
| `restricted.pdf` | AES, 256-bit | none (opens freely) | `owner` |

`restricted.pdf` is the common "anyone can open, but editing is restricted"
kind: encrypted with an empty user password.

## Spreadsheets

`sales.xlsx` was written by openpyxl and then re-saved by LibreOffice as an
Excel 2007+ workbook, so it has what Excel itself writes: shared strings,
cached formula results and date styles. It has two sheets:

- **Sales**: a header row, three data rows with text (including `&` and
  `<…>`), numbers, a boolean, formulas (`Total`), a date and a date-time; a
  merged range `A6:C6`; column A 24 wide.
- **Notes**: `A1` is text with leading and trailing spaces; `B2` is 0.5
  shown as a time.
