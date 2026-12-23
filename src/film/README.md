# Data film (prototype)

Drop in a CSV or Excel file and watch a one-minute film of its story, chosen by ordinary code from
sums over your rows. Pause to see which rows each number came from; if there is no story, it says so.

**Nobody has seen this in a browser yet.** It was built on a machine without one. The pictures in
`changes/0016-data-film/stills/` were drawn by a stand-in (Cairo, with the Inter typeface).

## Judge it in five minutes
```bash
npm run build && npx vite preview
```
Open `http://localhost:4173/film.html`.

1. Press **Try the sample**, then **Play**. Does it feel like a film or like slides? Watch the turn,
   about 20 seconds in.
2. Pause there. Press a number, and look at its rows. Save them as CSV and add them up yourself.
3. Read **What was done with the file**. The sample has a part month, total rows, blanks, mixed dates
   and names in capitals.
4. Under **What was looked for**, press **Tell this one**.
5. Drop in a file of your own. Is it the story you would have told?
6. Press **Save as web page** and open the file. Try **Save as video** too.

## What is real and what is made up
- Real: the reading, the search for a story, the checks, the numbers, the drawing and the saving.
- Made up: the sample bakery and every test file. No model is used anywhere.

## What doesn't work yet, or isn't known
- Playing, sound, recording and touch have not been tried in any browser.
- The video has no voice, as browsers can't record their own.
- One story per film. A season on top of a trend gets one of the two.
- Files of about 30 rows with several columns of names often get a story from chance alone (up to 3 in 10).
- Levels such as daily active users are added up over a month unless the column's name gives them away.
- English only. Links between two numbers are not looked for.
- The held-out results are in `changes/0016-data-film/results.md`, misses included.

## The three best next steps
1. Watch it in Chrome, Safari and on a phone, and fix the pace by eye.
2. Try it on ten real files, and write down the story a person would tell before pressing play.
3. Let Filter and Match hand their result straight to it.

## How it fits together
`read.ts` and `model.ts` clean the file, `findings.ts` looks and checks, `facts.ts` does the sums,
`story.ts` writes the script, `paint.ts` draws a moment of it, `player.ts` keeps time with the voice,
`html.ts` and `record.ts` save it. `desk.ts` holds the open file inside `worker.ts`.
