# Find odd rows

blobsmash learns what is usual in your file and lists the rows that don't fit, each with a reason. Use it to check a list of payments, stock or customers before you trust it.

[Open Find odd rows](https://blobsmash.com/odd.html) · Sample file: [expenses.csv](samples/expenses.csv)

This tool is optional. Nothing of it is downloaded until you open it, and the checking happens on your device.

## Example: a list of expenses

1. Choose **expenses.csv**. It has 600 payments, and two of them are wrong. The check starts by itself.
2. Read the top of the list:

| | Why |
| --- | --- |
| 1 | "amount" is 4315.6. Rows like this are usually around 440.6. |
| 2 | "category" is "Fuel". Rows like this usually say "Electricity". |

The first is a payment with the decimal point in the wrong place. The second is an electricity bill filed under fuel. The next rows are ordinary payments that are a little high or low.

3. To keep the list, choose **These 100 rows** or **All 600 rows** and download. The file has two extra columns: the row's place in the list and the reason.

## Reading the result

- **"1 of 600 rows stands out"** counts only rows far from the rest. Look a little further down the list too: here the second mistake was in second place, but didn't count as standing out.
- **"No row stands out"** means nothing is far from the rest. Every file has an oddest row, so the list is still there.
- **Odd doesn't mean wrong.** A large order can be real. You know your data better than the tool does.

If a column keeps giving reasons you don't care about, click its name in a reason to leave it out and check again. You can also pick the columns yourself under **Choose which columns count**.

## What it misses

Don't treat an empty or short list as proof that a file is right. We hid mistakes in seven public data files, and it found about half: 7 in 10 of the wrong numbers, but only 3 in 10 of the wrong categories.

- A column that has nothing to do with the others can't be checked.
- A mistake that is made often looks normal.
- In a column with 20 or fewer different numbers, such as a short price list, a wrong amount may not stand out.
