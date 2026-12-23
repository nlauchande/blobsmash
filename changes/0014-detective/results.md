# Results: 0014-detective

Written by `eval/report.mjs` from the files in `raw/`. Not edited by hand.

**Read this first.** The same agent wrote the folders and the rules. The held-out folders use other layouts, names and kinds of dirt, were written before the rules and were run once after the rules were frozen, but they still share one author’s idea of what "messy" means. Expect real folders to go worse than these numbers. The three public folders at the end were not made by me, and are small.

- Development: 45 folders (9 layouts, 5 seeds each), 160 files, 750 columns. Rules at `6d29bd5`, 2026-12-23, Node v22.24.0, 4 × Intel(R) Xeon(R) Processor @ 2.30GHz, 72 s in all.

- Held-out: 40 folders (8 layouts, 5 seeds each), 155 files, 815 columns. Rules at `6d29bd5`, 2026-12-23, Node v22.24.0, 4 × Intel(R) Xeon(R) Processor @ 2.30GHz, 79 s in all.

## What it says about files and columns

|  | Development | Held-out |
| --- | --- | --- |
| Files whose header and rows were read right | 100.0% (160 of 160) | 100.0% (155 of 155) |
| Subject right ("can’t tell" is right for files outside its 20 subjects) | 100.0% (160 of 160) | 96.8% (150 of 155) |
| Subject right when it named one | 100.0% (155 of 155) | 96.0% (120 of 125) |
| Subject right when it said "looks like" rather than "might be" | 100.0% (150 of 150) | 100.0% (120 of 120) |
| Column meaning right | 99.3% (745 of 750) | 96.4% (786 of 815) |

Column meaning, by true meaning (share found):

| True meaning | Development | Held-out |
| --- | --- | --- |
| id | 100.0% (205 of 205) | 95.8% (230 of 240) |
| date | 100.0% (105 of 105) | 100.0% (80 of 80) |
| money | 100.0% (80 of 80) | 97.8% (88 of 90) |
| number | 100.0% (45 of 45) | 100.0% (65 of 65) |
| email | 100.0% (30 of 30) | 100.0% (25 of 25) |
| phone | 100.0% (20 of 20) | 100.0% (10 of 10) |
| country | 100.0% (15 of 15) | 100.0% (35 of 35) |
| category | 96.0% (120 of 125) | 91.7% (133 of 145) |
| name | 100.0% (60 of 60) | 91.7% (55 of 60) |
| yes/no | 100.0% (25 of 25) | 100.0% (30 of 30) |
| text | 100.0% (40 of 40) | 100.0% (35 of 35) |

<details><summary>Development: what it got wrong (0 kinds of subject mistake, 1 kinds of column mistake)</summary>

- column, 5×: strangers · branches.csv · branch: category, said text

</details>

<details><summary>Held-out: what it got wrong (1 kinds of subject mistake, 9 kinds of column mistake)</summary>

- subject, 5×: zendesk · export/csat.csv: survey answers, said support tickets
- column, 5×: northwind · Orders.csv · ShipVia: id, said number
- column, 5×: northwind · Employees.csv · Title: category, said text
- column, 5×: weather · stations.csv · site: category, said text
- column, 5×: weather · expenses-field-team.csv · Paid by: name, said category
- column, 3×: hris · workers.csv · Cost Center: id, said category
- column, 2×: shopify · orders_export.csv · Shipping: money, said number
- column, 2×: northwind · Customers.csv · ContactTitle: category, said text
- column, 1×: hris · staff_master.csv · Cost Center: id, said category
- column, 1×: hris · Headcount June.csv · Cost Center: id, said category

</details>

## Cleaning, as the page opens

Only the steps that are on by default, no question answered.

|  | Development | Held-out |
| --- | --- | --- |
| Planted dirt put right (recall) | 97.9% (16,126 of 16,468) | 98.2% (16,109 of 16,399) |
| Cells changed | 16,169 | 16,115 |
| …that did not end up wrong (precision) | over 99.9% (16,166 of 16,169) | 100.0% (16,115 of 16,115) |
| …**changed to something wrong** | **3** | **0** |
| …same value, written another way | 0 | 0 |
| …tidied, but a slip is still in them | 40 | 6 |
| Stray rows removed (copies, totals, repeated headers) | 5.7% (20 of 351) | 7.9% (24 of 304) |
| Real rows removed by mistake | 0 | 0 |

| Put right, by kind of dirt | Development | Held-out |
| --- | --- | --- |
| Stray spaces | 100.0% (2,010 of 2,010) | 100.0% (1,874 of 1,874) |
| Blank-like values | 100.0% (91 of 91) | 50.9% (112 of 220) |
| Mixed dates | 97.3% (6,106 of 6,277) | over 99.9% (4,273 of 4,276) |
| Written numbers | 100.0% (6,770 of 6,770) | 100.0% (8,571 of 8,571) |
| Spelling (case, dash, dot) | 98.1% (1,149 of 1,171) | 98.1% (1,279 of 1,304) |
| Typing slips | 0.0% (0 of 149) | 0.0% (0 of 154) |

## Cleaning, with every suggestion switched on

Every switch on, and day-or-month questions answered as the file’s owner would. This is what the off-by-default steps would do if someone accepted them all without looking.

|  | Development | Held-out |
| --- | --- | --- |
| Planted dirt put right (recall) | 99.9% (16,272 of 16,296) | 99.7% (16,210 of 16,251) |
| Cells changed | 20,743 | 19,743 |
| …that did not end up wrong (precision) | 99.4% (20,615 of 20,743) | 99.1% (19,570 of 19,743) |
| …**changed to something wrong** | **128** | **173** |
| …same value, written another way | 4,342 | 3,359 |
| …tidied, but a slip is still in them | 1 | 1 |
| Stray rows removed (copies, totals, repeated headers) | 100.0% (351 of 351) | 100.0% (304 of 304) |
| Real rows removed by mistake | 0 | 0 |

| Put right, by kind of dirt | Development | Held-out |
| --- | --- | --- |
| Stray spaces | 99.8% (1,995 of 1,998) | 99.4% (1,847 of 1,859) |
| Blank-like values | 100.0% (88 of 88) | 100.0% (218 of 218) |
| Mixed dates | 100.0% (6,212 of 6,212) | over 99.9% (4,228 of 4,231) |
| Written numbers | 100.0% (6,698 of 6,698) | 100.0% (8,492 of 8,492) |
| Spelling (case, dash, dot) | 98.4% (1,136 of 1,154) | 98.1% (1,272 of 1,297) |
| Typing slips | 97.9% (143 of 146) | 99.4% (153 of 154) |

<details><summary>Development: cells changed to something wrong, by column (3)</summary>

- 125×, everything on · clinic · patients.csv · Medical Aid: such as `None` → `(empty)`, should be `None`
- 3×, as opened · clinic · doctors.csv · Speciality: such as `GP.` → `gp`, should be `GP`
- 3×, everything on · clinic · doctors.csv · Speciality: such as `GP.` → `gp`, should be `GP`

</details>

<details><summary>Held-out: cells changed to something wrong, by column (1)</summary>

- 173×, everything on · chinook · music/Track.csv · Genre: such as `None` → `(empty)`, should be `None`

</details>

## Questions

|  | Development | Held-out |
| --- | --- | --- |
| Asked | 7 | 0 |
| Needed (dates in the file really could be read both ways) | 9 | 0 |

## Joins

A pair counts as found only if both columns are right. Pairs that share a parent also in the folder, such as payments and subscriptions of the same customers, are neither right nor wrong ("fine").

|  | Development | Held-out |
| --- | --- | --- |
| True joins found (recall) | 100.0% (90 of 90) | 100.0% (105 of 105) |
| Suggestions that are true (precision) | 100.0% (90 of 90) | 100.0% (105 of 105) |
| Right about one-to-one or one-to-many, and which side | 97.8% (88 of 90) | 100.0% (105 of 105) |
| "Fine" pairs also suggested | 1 | 0 |

Development: no mistakes.

Held-out: no mistakes.

## Public folders I did not make

The answers were typed in by the same agent before running any rule on them. Cleaning isn’t scored, because no clean copy exists; what it did is listed. Two caveats on Northwind: one held-out layout imitates it, so it isn’t wholly new to the author; and the first attempt stopped before any result, because rows of `customers.csv` hold unquoted commas that the scoring script didn’t expect. Only the script was changed. Those rows are shifted one column to the right in the source file; the page says so but can’t repair them.

### Jaffle Shop (dbt)

Could be looked at while fixing rules. 3 files from <https://raw.githubusercontent.com/dbt-labs/jaffle-shop-classic/main/seeds/>, rules at `6d29bd5`.

|  |  |
| --- | --- |
| Subject right | 100.0% (3 of 3) |
| Column meaning right | 100.0% (11 of 11) |
| True joins found | 100.0% (2 of 2) |
| Suggestions that are true | 100.0% (2 of 2) |

### nycflights13 lookup files

Could be looked at while fixing rules. 3 files from <https://raw.githubusercontent.com/tidyverse/nycflights13/main/data-raw/>, rules at `6d29bd5`.

|  |  |
| --- | --- |
| Subject right | 100.0% (3 of 3) |
| Column meaning right | 100.0% (19 of 19) |
| True joins found | none (0 of 0) |
| Suggestions that are true | none (0 of 0) |

- cleaning, off: airports.csv: Also empty words such as “none” in tzone, 3×, such as `NA` → `(empty)`
- cleaning, on: planes.csv: Empty the “no value” cells in year, 70×, such as `NA` → `(empty)`
- cleaning, on: planes.csv: Empty the “no value” cells in speed, 3299×, such as `NA` → `(empty)`

### Northwind

Run once, after the rules were frozen. 11 files from <https://raw.githubusercontent.com/neo4j-contrib/northwind-neo4j/master/data/>, rules at `4a52e24`.

|  |  |
| --- | --- |
| Subject right | 90.9% (10 of 11) |
| Column meaning right | 85.1% (74 of 87) |
| True joins found | 90.0% (9 of 10) |
| Suggestions that are true | 100.0% (9 of 9) |

- subject: employee-territories.csv: can’t tell, said employees
- column: categories.csv · picture: text, said category
- column: customers.csv · postalCode: id, said text
- column: customers.csv · Column 12: no such column, said phone
- column: employees.csv · titleOfCourtesy: category, said text
- column: employees.csv · postalCode: id, said text
- column: employees.csv · photo: text, said category
- column: employees.csv · reportsTo: id, said number
- column: employees.csv · photoPath: text, said category
- column: orders.csv · shipVia: id, said number
- column: orders.csv · shipPostalCode: id, said text
- column: orders.csv · Column 15: no such column, said country
- column: suppliers.csv · postalCode: id, said text
- column: suppliers.csv · Column 13: no such column, said text
- missed join: shippers.csv:shipperID = orders.csv:shipVia
- cleaning, on: customers.csv: Remove extra spaces in companyName, 1×, such as `Wolski  Zajazd` → `Wolski Zajazd`
- cleaning, on: customers.csv: Remove extra spaces in city, 24×, such as ` 12` → `12`
- cleaning, on: customers.csv: Empty the “no value” cells in region, 45×, such as `NULL` → `(empty)`
- cleaning, on: customers.csv: Empty the “no value” cells in postalCode, 16×, such as `NULL` → `(empty)`
- cleaning, on: customers.csv: Empty the “no value” cells in fax, 15×, such as `NULL` → `(empty)`
- cleaning, on: customers.csv: Empty the “no value” cells in Column 12, 7×, such as `NULL` → `(empty)`
- cleaning, on: employees.csv: Empty the “no value” cells in region, 4×, such as `NULL` → `(empty)`
- cleaning, on: employees.csv: Empty the “no value” cells in reportsTo, 1×, such as `NULL` → `(empty)`
- cleaning, off: employees.csv: Write the dates in birthDate one way (2025-01-31), 9×, such as `1937-09-19 00:00:00.000` → `1937-09-19`
- cleaning, off: employees.csv: Write the dates in hireDate one way (2025-01-31), 9×, such as `1993-10-17 00:00:00.000` → `1993-10-17`
- cleaning, on: orders.csv: Empty the “no value” cells in shippedDate, 21×, such as `NULL` → `(empty)`
- cleaning, on: orders.csv: Remove extra spaces in shipCity, 176×, such as ` 12` → `12`
- cleaning, on: orders.csv: Empty the “no value” cells in shipRegion, 414×, such as `NULL` → `(empty)`
- cleaning, on: orders.csv: Empty the “no value” cells in shipPostalCode, 112×, such as `NULL` → `(empty)`
- cleaning, off: orders.csv: Write the dates in orderDate one way (2025-01-31), 830×, such as `1998-02-26 00:00:00.000` → `1998-02-26`
- cleaning, off: orders.csv: Write the dates in requiredDate one way (2025-01-31), 830×, such as `1998-03-26 00:00:00.000` → `1998-03-26`
- cleaning, on: suppliers.csv: Remove extra spaces in contactName, 3×, such as ` Ltd.` → `Ltd.`
- cleaning, on: suppliers.csv: Remove extra spaces in city, 6×, such as ` 75` → `75`
- cleaning, on: suppliers.csv: Empty the “no value” cells in region, 13×, such as `NULL` → `(empty)`
- cleaning, on: suppliers.csv: Empty the “no value” cells in postalCode, 7×, such as `NULL` → `(empty)`
- cleaning, on: suppliers.csv: Empty the “no value” cells in fax, 13×, such as `NULL` → `(empty)`
- cleaning, on: suppliers.csv: Empty the “no value” cells in homePage, 20×, such as `NULL` → `(empty)`
- cleaning, on: suppliers.csv: Empty the “no value” cells in Column 13, 7×, such as `NULL` → `(empty)`
