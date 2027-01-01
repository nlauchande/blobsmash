# Combine files

Turn several files into one: PDFs and images into a PDF, CSVs into a CSV, or workbooks into a workbook.

[Open Combine files](https://blobsmash.com/combine.html) · Sample files: [sales-jan.csv](samples/sales-jan.csv), [sales-feb.csv](samples/sales-feb.csv) and [sales-mar.csv](samples/sales-mar.csv)

## Example: three months of sales

1. Under **What do you want to combine?**, choose **CSVs**.
2. Choose the three files, or drop them on the page together.
3. They are listed by name, so February comes before January. Drag January to the top, or use the arrows.
4. Type a name under **Save as** and click **Combine 3 CSVs & download**.

You get one file with 60 rows and a single header. March has its columns in another order and an extra one called `discount`. blobsmash lines the columns up by name and leaves `discount` empty for January and February.

## What you get

**PDFs and images**

- One PDF, with the pages in the order of the list. Each image becomes a page.
- **Page size** sets images to A4 or keeps their own size. You can turn an image a quarter at a time.
- A password-protected PDF asks for its password. The combined PDF is not protected.
- Bookmarks and form fields you can fill in are not kept.

**CSVs**

- One CSV with one header row.
- Files can use commas, semicolons, tabs or pipes. The result uses whatever the first file uses.

**Excel workbooks**

- One workbook with every sheet of every file. The sheets are not stacked into one.
- Values, dates, column widths and merged cells are kept.
- Colours, charts and other formatting are not. A formula becomes its last result.

To stack the rows of several workbooks into one table, save each as CSV and combine the CSVs.

## Good to know

- You combine one kind of file at a time. Once the list has files in it, files of another kind are turned away with a note.
- A damaged file never goes in silently. If some pages of a PDF can still be read, you can choose to use only those.
