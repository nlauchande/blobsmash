# Using blobsmash

blobsmash is a set of tools for data files. It runs in your browser at [blobsmash.com](https://blobsmash.com), and your files are never uploaded. There is nothing to install and no account.

## Which tool do I need?

| I want to | Use |
| --- | --- |
| Pull some rows out of a file, even one too big for Excel | [Find rows](find-rows.md) |
| Add columns from one file to another, like VLOOKUP | [Match two files](match-two-files.md#add-details-from-another-file) |
| See who is on one list and not on the other | [Match two files](match-two-files.md#compare-two-lists) |
| Check that two files agree, such as invoices and a bank statement | [Match two files](match-two-files.md#reconcile-two-files) |
| Turn several files into one | [Combine files](combine-files.md) |
| Fill in a column by learning from rows where you know the answer | [Predict a column](predict-a-column.md) |
| Spot rows that look wrong | [Find odd rows](find-odd-rows.md) |

Not sure? Drop your file anywhere on the [home page](https://blobsmash.com). It shows only the tools that can open it, and the one you choose opens with the file already loaded.

## Your first two minutes

1. Download the sample file [orders.csv](samples/orders.csv).
2. Open [Find rows](https://blobsmash.com/filter.html) and drop the file on the page.
3. In the first condition, choose **status**, then **is**, and type `unpaid`.

The page says "30 of 300 rows match" and lists them. **Download CSV** saves those 30 rows as a new file. Your original file is never changed, by this or any other tool.

Every guide uses small sample files like this one, so you can follow along before you try your own.

## Files it opens

| Tool | CSV, TSV, TXT | Excel (.xlsx, .xlsm) | Parquet | JSON | PDF, JPEG, PNG, HEIC |
| --- | --- | --- | --- | --- | --- |
| Find rows, Match two files, Predict a column, Find odd rows | Yes | Yes | Yes | Yes | No |
| Combine files | Yes, but not .txt | Yes | No | No | Yes |

Old `.xls` workbooks don't open in any tool. Open them in Excel and save them as `.xlsx` first.

## More help

- [Privacy and working offline](privacy-and-offline.md)
- [Fixing common problems](common-problems.md)
