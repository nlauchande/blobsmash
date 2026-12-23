import { check, expect } from '../lib/check.mjs';
import { choose, combine, drop } from '../lib/app.mjs';
import { readCsv, readPdf, readXlsx } from '../lib/read.mjs';

const labels = async (path) => (await readPdf(path)).map((p) => p.text);
const near = (colour, [r, g, b]) => Math.abs(colour[0] - r) + Math.abs(colour[1] - g) + Math.abs(colour[2] - b) < 60;

check('combine/pdf-order', 'Combine: PDFs reordered by dragging, by buttons and by keyboard', async ({ page, trouble }) => {
  // Tall enough for every row: the mouse can't press what is below the window.
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.goto('combine.html');
  await combine.add(page, 'c.pdf', 'a.pdf', 'b.pdf');
  expect(await combine.names(page)).toEqual(['a.pdf', 'b.pdf', 'c.pdf']); // name order
  await expect(page.locator('#summary')).toHaveText('3 files · 6 pages');

  // Drag the last row to the top.
  const from = await combine.row(page, 'c.pdf').locator('.file__grip').boundingBox();
  const to = await combine.row(page, 'a.pdf').boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y - 40, { steps: 5 });
  await page.mouse.move(from.x + from.width / 2, to.y - 10, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => combine.names(page)).toEqual(['c.pdf', 'a.pdf', 'b.pdf']);

  await combine.row(page, 'a.pdf').locator('[data-action=down]').click();
  await expect.poll(() => combine.names(page)).toEqual(['c.pdf', 'b.pdf', 'a.pdf']);

  const grip = combine.row(page, 'a.pdf').locator('.file__grip');
  await grip.focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => combine.names(page)).toEqual(['c.pdf', 'a.pdf', 'b.pdf']);
  await expect(grip).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => combine.names(page)).toEqual(['a.pdf', 'c.pdf', 'b.pdf']);

  await page.locator('#filename').fill('Ordem é esta');
  const file = await combine.merge(page);
  expect(file.name).toBe('Ordem é esta.pdf');
  expect(await labels(file.path)).toEqual(['A1', 'A2', 'C1', 'B1', 'B2', 'B3']);
  expect(trouble).toEqual([]);
});

check('combine/pdf-previews', 'Combine: PDF thumbnails and the strip of pages are really drawn', async ({ page, trouble }) => {
  await page.goto('combine.html');
  await combine.add(page, 'a.pdf', 'b.pdf');
  for (const name of ['a.pdf', 'b.pdf']) {
    const thumb = await combine.thumb(page, name);
    expect(thumb.width / thumb.height).toBeCloseTo(0.75, 1);
    expect(thumb.ink).toBeGreaterThan(0.01); // the page's big label
    expect(thumb.ink).toBeLessThan(0.5);
  }
  await combine.row(page, 'b.pdf').locator('.file__toggle').click();
  const sheets = combine.row(page, 'b.pdf').locator('.page__sheet canvas');
  await expect(sheets).toHaveCount(3, { timeout: 20_000 });
  const dark = await sheets.evaluateAll((all) =>
    all.map((c) => {
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] < 100 && data[i + 3] > 200) n++;
      return n;
    }),
  );
  expect(Math.min(...dark)).toBeGreaterThan(20);
  expect(new Set(dark).size).toBeGreaterThan(1); // B1, B2 and B3 are different pages
  expect(trouble).toEqual([]);
});

check('combine/images', 'Combine: JPEG (one turned by EXIF) and PNG with a PDF', async ({ page, trouble }) => {
  await page.goto('combine.html');
  await combine.add(page, 'a.pdf', 'landscape.jpg', 'sideways-exif6.jpg', 'small.png');
  const flat = await combine.thumb(page, 'landscape.jpg');
  const turned = await combine.thumb(page, 'sideways-exif6.jpg');
  await combine.thumb(page, 'small.png');
  expect(flat.width).toBeGreaterThan(flat.height);
  expect(turned.height).toBeGreaterThan(turned.width);
  // Stored sideways: only turned the right way does the blue deepen from top to bottom.
  const blue = Object.fromEntries(Object.entries(turned.corners).map(([corner, colour]) => [corner, colour[2]]));
  expect(blue.bottomLeft - blue.topLeft).toBeGreaterThan(12);
  expect(Math.abs(blue.topRight - blue.topLeft)).toBeLessThan(8);
  await expect(combine.row(page, 'small.png').locator('.file__badge')).toBeVisible();
  await combine.row(page, 'landscape.jpg').locator('[data-action=rotate]').click();
  const rotated = await combine.thumb(page, 'landscape.jpg');
  expect(rotated.height).toBeGreaterThan(rotated.width);

  const pages = await readPdf((await combine.merge(page)).path);
  expect(pages.map((p) => [p.text, p.images])).toEqual([['A1', 0], ['A2', 0], ['', 1], ['', 1], ['', 1]]);
  expect(pages.slice(2).map((p) => [p.width, p.height])).toEqual([[595, 842], [595, 842], [842, 595]]);
  expect(trouble).toEqual([]);
});

check('combine/heic', 'Combine: a HEIC photo is turned into a page, or refused with advice', async ({ page, trouble, note }) => {
  await page.goto('combine.html');
  await combine.add(page, 'a.pdf', 'b.pdf', 'two-tone.heic');
  const row = combine.row(page, 'two-tone.heic');
  if ((await row.getAttribute('data-status')) === 'error') {
    note('no HEIC decoder in this build, so the page refuses it with advice');
    await expect(row.locator('.file__detail')).toHaveText("This browser can't open HEIC photos. Save it as a JPEG and add it again. It will be skipped.");
    expect(await labels((await combine.merge(page)).path)).toEqual(['A1', 'A2', 'B1', 'B2', 'B3']);
  } else {
    note('HEIC decoded');
    const thumb = await combine.thumb(page, 'two-tone.heic');
    expect(near(thumb.corners.topLeft, [30, 90, 200]) && near(thumb.corners.topRight, [230, 120, 30])).toBe(true);
    const pages = await readPdf((await combine.merge(page)).path);
    expect(pages.map((p) => p.images)).toEqual([0, 0, 0, 0, 0, 1]);
  }
  expect(trouble).toEqual([]);
});

check('combine/encrypted', 'Combine: locked PDFs, a wrong password, then the right one', async ({ page, trouble }) => {
  await page.goto('combine.html');
  await combine.add(page, 'aes-128.pdf', 'aes-256.pdf', 'rc4-128.pdf', 'restricted.pdf');
  await expect(page.locator('#files > li[data-status=locked]')).toHaveCount(3);
  await expect(combine.row(page, 'restricted.pdf')).toHaveAttribute('data-status', 'ready');
  const type = async (name, password) => {
    await combine.row(page, name).locator('input[type=password]').fill(password);
    await page.keyboard.press('Enter');
  };
  await type('aes-256.pdf', 'nope');
  await expect(combine.row(page, 'aes-256.pdf').locator('.file__detail')).toHaveText("That password didn't work. Try again.");
  await expect(combine.row(page, 'aes-256.pdf').locator('input[type=password]')).toBeFocused();
  for (const name of ['aes-128.pdf', 'aes-256.pdf', 'rc4-128.pdf']) {
    await type(name, 'secret');
    await expect(combine.row(page, name)).toHaveAttribute('data-status', 'ready');
  }
  expect(await labels((await combine.merge(page)).path)).toEqual(['E1', 'E2', 'E1', 'E2', 'E1', 'E2', 'E1', 'E2']);
  expect(trouble).toEqual([]);
});

check('combine/encrypted-previews', 'Combine: an unlocked PDF gets its thumbnail', async ({ page, trouble }) => {
  await page.goto('combine.html');
  await combine.add(page, 'aes-256.pdf', 'restricted.pdf');
  await combine.row(page, 'aes-256.pdf').locator('input[type=password]').fill('secret');
  await page.keyboard.press('Enter');
  for (const name of ['aes-256.pdf', 'restricted.pdf']) expect((await combine.thumb(page, name)).ink).toBeGreaterThan(0.001);
  expect(trouble).toEqual([]);
});

check('combine/csv', 'Combine: CSVs with different headers and separators', async ({ page, trouble }) => {
  await page.goto('combine.html');
  await page.locator('[data-kind=csv]').click();
  await combine.add(page, 'north.csv', 'south.csv', 'west.csv');
  await expect(page.locator('#summary')).toHaveText('3 files · 5 rows');
  const file = await combine.merge(page);
  expect(file.name).toBe('merged.csv');
  expect(readCsv(file.path)).toEqual([
    ['name', 'qty', 'note', 'region'],
    ['Ada', '1', 'x, y', ''],
    ['Ben', '2', '', ''],
    ['Çelik', '3', '', 'South'],
    ['Dee "D"', '4', '', 'South'],
    ['Eva', '5', 'semi', ''],
  ]);
  expect(trouble).toEqual([]);
});

check('combine/excel', 'Combine: Excel workbooks keep every sheet', async ({ page, trouble }) => {
  await page.goto('combine.html#excel');
  await expect(page.locator('#kind input[value=excel]')).toBeChecked();
  await combine.add(page, 'book.xlsx', 'single.xlsx', 'sales.xlsx');
  const file = await combine.merge(page);
  expect(file.name).toBe('merged.xlsx');
  const sheets = readXlsx(file.path);
  expect(sheets.map((s) => s.name)).toEqual(['book First', 'book Second & last', 'sales Sales', 'sales Notes', 'single']);
  expect(sheets[0].rows).toEqual([['k', 'v'], ['one', 1]]);
  expect(sheets[1].rows).toEqual([['when'], [45351]]); // 2024-02-29
  expect(sheets[4].rows).toEqual([['only'], [42]]);
  expect(trouble).toEqual([]);
});

check('combine/drop', 'Combine: dropped files; the kind follows them; a stray one is refused', async ({ page, trouble }) => {
  await page.goto('combine.html');
  await drop(page, 'main', 'south.csv', 'north.csv');
  await expect(page.locator('#kind input[value=csv]')).toBeChecked();
  await expect.poll(() => combine.names(page)).toEqual(['north.csv', 'south.csv']);
  await drop(page, 'main', 'a.pdf');
  await expect(page.locator('#status')).toContainText("a.pdf wasn't added");
  expect(trouble).toEqual([]);
});

check('combine/bad-files', 'Combine: a broken file is flagged and the rest still combine', async ({ page }) => {
  await page.goto('combine.html#excel');
  await choose(page, '#choose', 'book.xlsx', 'single.xlsx', 'broken.xlsx');
  await expect(combine.row(page, 'broken.xlsx')).toHaveAttribute('data-status', 'error');
  await expect(combine.row(page, 'broken.xlsx').locator('.file__detail')).toContainText("This isn't an Excel workbook, or it's damaged.");
  expect(readXlsx((await combine.merge(page)).path).length).toBe(3);
});
