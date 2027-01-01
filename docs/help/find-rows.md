# Find rows

Open a file, say which rows you want, and download just those. It works on files too big for Excel to open.

[Open Find rows](https://blobsmash.com/filter.html) · Sample file: [orders.csv](samples/orders.csv)

## Example: large unpaid orders

1. Choose **orders.csv**, or drop it on the page. Under the name you see "300 rows".
2. In the first condition, choose the column **status**, then **is**, and type `unpaid`. The count changes to "30 of 300 rows match".
3. Click **+ Add condition**. Choose **amount**, then **≥**, and type `1000`. Now 13 rows match.
4. Check the rows in the table, change the name under **Save as** if you like, and click **Download CSV**, **Download Excel** or **Download JSON**.

The table shows the first 100 rows. The download has all of them.

## All or any

At the top of the conditions you can choose **all** or **any**:

- **all** keeps a row only when every condition is true. In the example, that is 13 rows.
- **any** keeps a row when at least one is true: unpaid, or 1000 and over. In the example, that is 128 rows.

## Conditions you can use

| Column holds | Conditions |
| --- | --- |
| Text | is, is not, contains, does not contain, starts with, ends with, is one of |
| Numbers | =, ≠, >, ≥, <, ≤, between |
| Dates | is on, is before, is after, is between |
| Yes/no | is yes, is no |

Every kind of column also has **is empty**, and all but yes/no have **is not empty**.

- Capitals don't matter in text: `cape town` finds "Cape Town".
- For **is one of**, put commas between the values: `paid, refunded`.
- **is before** and **is after** leave out the date you type. **between** includes both ends.
- **is not** and **does not contain** also keep rows where the cell is empty.

## Good to know

- **Workbooks with several sheets:** choose the sheet under the file name.
- **Excel's limit:** a sheet holds 1,048,576 rows with the header. If more rows match, download CSV instead.
- **JSON downloads** have one row per line (the file ends in `.jsonl`).
- **Nested JSON** is opened out into columns such as `address.city`.
- **Show query** shows the conditions as SQL, if you want to use them somewhere else.
