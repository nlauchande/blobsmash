# Predict a column

Give blobsmash a file where you already know the answers. It learns the pattern, tells you how often it is right, and fills in the answers for another file. No code needed.

[Open Predict a column](https://blobsmash.com/learn.html) · Sample files: [members-last-year.csv](samples/members-last-year.csv) and [members-this-year.csv](samples/members-this-year.csv)

This tool is optional. Nothing of it is downloaded until you open it, and the learning happens on your device.

## Example: who will renew?

Last year's file says whether each of 800 gym members renewed. This year's file has 120 members, and you want to know who is likely to leave.

1. Choose **members-last-year.csv**.
2. Under **Which column do you want to predict?**, choose **renewed**. It suggests **A category**, because the answer is one of a few values. For an amount, such as a price, it suggests **A number**.
3. Look at the columns it will learn from. It leaves out `member_id`, because an ID doesn't describe anyone.
4. Click **Train**.
5. Read the result (see below). If it is good enough, go to **Fill in another file** and choose **members-this-year.csv**.
6. Download the file. It has two new columns: **predicted renewed**, and how sure the guess is, from 0 to 1.

Yes and no come back as `true` and `false`.

## Is it any good?

It keeps a fifth of the rows aside, and tests itself on those.

> Right 83% of the time on 160 rows it had never seen. Always guessing "true" would be right 68% of the time.

**Compare the two numbers.** 83% is useful here because it is well above 68%. If they are close, the other columns say little about the answer, and you shouldn't rely on the guesses.

- **Where it is right, and what it mixes up** shows which answers it gets wrong. Here it finds 89% of the members who renewed, but only 69% of those who left.
- **What it goes by** lists the columns that matter most. They show what the model uses, not what causes the answer.

## Before you rely on it

- **Leave out columns you wouldn't know in time.** A "cancellation date" column gives the answer away, but you won't have it for this year's members. blobsmash warns you when a column looks like this.
- **Have enough rows.** It needs at least 30 with an answer. A few hundred is better.
- **The guesses are guesses.** Be careful with decisions that affect people, and check them yourself.

## Keep the model for later

**Save this model** gives you a small `.blobsmash` file. Next time, click **Open a saved model** and go straight to filling in a file.

The saved model holds none of your rows. It does hold column names, the name of your file and some values from it, which the page lists before you save. Look at the list before you share the model.
