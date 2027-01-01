# Spec: 0024-few-values

Status: approved
Risk: routine

*Approved by Natu on 2027-01-01, on the decision card in the project thread.*
<!-- draft -> approved (a human sets this here AND in intent.md) -> done -->

## Behaviour
1. A number column with 3 to 20 different values is still judged as categories.
2. A value that is hardly ever used in that column (in at most 2 rows, or 0.2% of the rows if that is more)
   is **also** judged by its size, as in any other number column. The worse of the two counts.
3. The reason then gives a usual number, such as "“price” is 4,200. Rows like this are usually around 420."
   It may be a little off the exact price in the list, as in other number columns.

## Edge cases
- Yes/no columns (two values) are judged as today.
- Values used more often are never judged by size, so a real but less common price isn't flagged for it.

## Trial
A working version was tried before approval. It is the one built here.

| | Today | With the change |
|---|---|---|
| One wrong number in 27 made-up files (200, 600 and 5,000 rows): comes first | 20 | 27 |
| The same: counted as standing out | 11 | 27 |
| Rows that stand out in 18 made-up files without a mistake | 4 | 4 |
| Mistakes found in the seven public files of 0022 | 277 of 509 | 290 of 509 |

In the public files, the gain is in King County (64 to 73 of 100) and Bank marketing (38 to 42 of 100).

## Acceptance tests
| # | Given / when / then | Test |
|---|---|---|
| 1 | Given 12 prices and one price ten times too big or small, in 200, 600 or 5,000 rows, then that row is first and stands out, and the reason names a number near the right price | `few.test.ts` |
| 2 | Given ratings from 1 to 5 and one 55, then the same | `few.test.ts` |
| 3 | Given the same files without the mistake, then at most 2 rows stand out | `few.test.ts` |

The acceptance tests of 0022 must still pass, unchanged.

## Open questions
None.
