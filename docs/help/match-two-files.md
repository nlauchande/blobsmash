# Match two files

Put two files side by side and join them on a column they share, such as an email address or an invoice number. There are three things you can do:

- [Add details](#add-details-from-another-file) from one file to the other, like VLOOKUP
- [Compare two lists](#compare-two-lists) to see who is on both and who is missing
- [Reconcile](#reconcile-two-files) to check that amounts and dates agree

[Open Match two files](https://blobsmash.com/match.html)

The two files can be different types, such as a CSV and a workbook. File A is your main file and file B is the one you compare it with. If they are the wrong way round, click **Swap A and B**.

## Add details from another file

Sample files: [orders.csv](samples/orders.csv) and [customers.csv](samples/customers.csv)

The orders only have a customer number. Here you add each customer's name and city.

1. Choose **orders.csv** as file A and **customers.csv** as file B.
2. Keep **Add details** selected.
3. Under **Match rows where**, choose **customer** for A and **customer_id** for B. blobsmash picks the columns itself when their names are alike. These aren't, so you choose.
4. Read the line below: "294 of 300 rows in A (98%) find a match in B." A low number here usually means the wrong column.
5. Under **Columns to bring over**, untick what you don't need.
6. Click **Match files**, check the preview, and download.

All 300 orders are in the result. Six of them belong to customers who aren't in the customer list, so their new columns are empty.

**If a key appears more than once in B**, each row of A takes the first match. To get a row for every match instead, change **When a key repeats in B** to **repeat the row for each match**.

## Compare two lists

Sample files: [customers.csv](samples/customers.csv) and [newsletter.csv](samples/newsletter.csv)

1. Choose **customers.csv** as file A and **newsletter.csv** as file B.
2. Select **Compare two lists**. The **email** columns are already chosen.
3. Click **Match files**.

The circles show 25 customers who don't get the newsletter (only in A), 35 who do (in both), and 10 readers who aren't customers (only in B).

Click a group, such as **Only in A**, to see its rows. The download holds the group you are looking at; choose **Rows** to get everything, with a `found_in` column that says where each row was found.

## Reconcile two files

Sample files: [invoices.csv](samples/invoices.csv) and [bank.csv](samples/bank.csv)

1. Choose **invoices.csv** as file A and **bank.csv** as file B.
2. Select **Reconcile**.
3. Under **Match rows where**, check that it says **invoice** and **reference**.
4. Under **Check that these agree**, check the pairs: **amount** with **amount**, within 0.01, and **date** with **date**, within 0 days.
5. Click **Match files**.

The result starts with the answer: "B is lower than A by 9,929.79", and the main cause, "3 rows are only in A". Those are three invoices that were never paid. Below it, each group shows how much of the gap it explains:

| Group | What it means here |
| --- | --- |
| Different amount (2) | Paid, but not the amount on the invoice |
| Different date (1) | The right amount on another day |
| Only in A (3) | Invoices with no payment |
| Only in B (1) | A bank fee with no invoice |
| Agree (74) | Everything matches |

**Download report (Excel)** gives you a workbook with a summary sheet and one sheet per group. **Download CSV** gives you the group on screen.

If payments normally arrive a few days late, allow for it: set the date check to within 7 days and match again.

## How values are matched

With **Ignore case, spaces and leading zeros** ticked, `00123` matches `123`, and `ANA@example.com` matches `ana@example.com`. Untick it when those differences matter.

- Rows with an empty key never match.
- If one column isn't enough to tell rows apart, click **+ Add another column**. Rows then have to match on both.
- Spelling has to be the same. "Acme Ltd" doesn't match "Acme Limited".
- When you reconcile, rows whose key appears more than once are listed as **Duplicate keys** and aren't checked.
