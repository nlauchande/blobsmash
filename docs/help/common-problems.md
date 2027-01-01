# Fixing common problems

## Opening a file

**"isn't a CSV, Excel, Parquet or JSON file"**
The tool goes by the end of the file name. Old `.xls` workbooks aren't supported: open them in Excel and save as `.xlsx`.

**"That doesn't look like an .xlsx workbook"**
The workbook may have a password, or be another kind of file with its name changed. Remove the password in Excel and save it again.

**"The query engine didn't download"**
The first use needs a connection. Check yours, then click **Try again**. If it keeps failing, your network may be blocking the file: try another one once. After that it works offline.

**A workbook opens on the wrong sheet**
Choose the sheet under the file name.

## Matching two files

**Few rows find a match, or none**

- Check that you chose the same kind of thing in both files, such as email and email.
- Keep **Ignore case, spaces and leading zeros** ticked.
- Look for differences in how values are written. `INV-1001` doesn't match `1001`.

**"That key repeats in both files"**
The column you chose has the same value on many rows in both files, so every one would pair with every other. Choose a column that is different on each row, or click **+ Add another column** and match on two.

## Downloading

**Download Excel is greyed out**
An Excel sheet holds 1,048,576 rows with the header, and your result has more. Download CSV instead.

**"The browser has no room for a file"**
Private windows can only keep files in memory. Use a normal window, or free some disk space.

**Accents look wrong when I open the CSV in Excel**
In Excel, use **Data**, then **From Text/CSV**, and choose UTF-8. Or download Excel instead of CSV.

## Size and speed

**"This needs more memory than the browser gives one tab"**
A browser gives each tab a few gigabytes, whatever your computer has. Keep only the columns you need, or split the file. Parquet files need much less memory than CSV or Excel.

**It is slow the first time**
The tools download an engine of about 8 MB on first use. After that it loads from your browser.

## The site itself

**"A new version of blobsmash is ready"**
Click **Reload** when you are done with what you are doing. Reloading clears the files you have open.

**Something looks wrong in Safari or Firefox**
blobsmash is tested in Chrome. Other browsers should work, but they haven't been tested fully. Try Chrome or Edge, and tell us what happened.

## Still stuck?

[Open an issue on GitHub](https://github.com/nlauchande/blobsmash/issues). Say which tool, which browser and what the message said. Issues are public, so don't attach real data.
