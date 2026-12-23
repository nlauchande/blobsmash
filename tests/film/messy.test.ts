import { describe, expect, it } from 'vitest';
import { buildModel } from '../../src/film/model';
import { readGrid } from '../../src/film/read';
import { guessDateOrder, parseDate, parseNumber, showNumber, toDay } from '../../src/film/values';
import { rowsToSheet, writeWorkbook } from '../../src/table/xlsx';
import { filmOf, modelOf, scriptOf } from './judge';
import { csv, daysIn, iso, rng, sprinkle } from './make';

const sum = (xs: ArrayLike<number>) => Array.from(xs).reduce((a, b) => a + b, 0);

describe('numbers', () => {
  it.each([
    ['R 1,234.50', false, 1234.5, 'R'],
    ['$1,000', false, 1000, '$'],
    ['(250.00)', false, -250, ''],
    ['-3', false, -3, ''],
    ['12-', false, -12, ''],
    ['1.234,50 €', true, 1234.5, '€'],
    ['1 234 567', false, 1234567, ''],
    ['45%', false, 45, '%'],
    ['ZAR 99', false, 99, 'R'],
    ['1e3', false, 1000, ''],
    ['12,34,567', false, 1234567, ''],
  ])('reads %s', (text, comma, value, unit) => {
    expect(parseNumber(text, comma)).toEqual({ value, unit });
  });
  it.each(['12 Main Road', '1.2.3', '2024-01-05', 'v2', '1,2', '', 'abc'])('does not read %j as a number', (text) => {
    expect(parseNumber(text)).toBeUndefined();
  });
  it('rounds for the ear and keeps the exact value', () => {
    expect(showNumber(4_213_400.4, 'R')).toEqual({ text: 'R4.21 million', say: '4.21 million rand', exact: 'R4,213,400.4' });
    expect(showNumber(-1250, '$').text).toBe('-$1,250');
    expect(showNumber(999_600).text).toBe('1 million');
    expect(showNumber(12)).toEqual({ text: '12', say: '12' });
  });
});

describe('dates', () => {
  const day = toDay(2024, 2, 5);
  it.each(['2024-03-05', '5/3/2024', '05.03.24', '5 Mar 2024', '5 March, 2024', 'Mar 5, 2024', '2024-03-05T10:00:00Z', 'Tue, 5 Mar 2024', '05-Mar-24'])('reads %s', (text) => {
    expect(parseDate(text)).toEqual({ day, form: 'day' });
  });
  it.each([['Mar 2024', 'month'], ['2024-03', 'month'], ['03/2024', 'month'], ['Q1 2024', 'quarter'], ['2024', 'year'], ['March', 'month-only']])('reads %s as a %s', (text, form) => {
    expect(parseDate(text)?.form).toBe(form);
  });
  it('refuses dates that do not exist', () => {
    expect(parseDate('31/02/2024')).toBeUndefined();
    expect(parseDate('hello')).toBeUndefined();
  });
  it('settles day first or month first from the rest of the column', () => {
    expect(guessDateOrder(['03/04/2024', '25/04/2024'])).toEqual({ order: 'dmy', basis: 'proven' });
    expect(guessDateOrder(['03/04/2024', '04/25/2024'])).toEqual({ order: 'mdy', basis: 'proven' });
    // All unclear, but month first runs in order.
    expect(guessDateOrder(['01/01/2024', '01/08/2024', '02/05/2024', '02/12/2024', '03/04/2024']).order).toBe('mdy');
  });
});

/** Two years of steady daily-ish sales, to spoil in different ways. */
function clean(seed = 5): (string | number)[][] {
  const r = rng(seed);
  const rows: (string | number)[][] = [['Date', 'Branch', 'Sales']];
  for (let i = 0; i < 18; i++) for (const g of ['North', 'South', 'East']) for (const [d, v] of sprinkle(r, 2023, i, 1000 * (1 + 0.04 * r.gauss()), 6)) rows.push([d, g, v]);
  return rows;
}

describe('messy files', () => {
  it('leaves out a last month that stops part-way, and says so', () => {
    const rows = clean();
    const cut = rows.filter((r, i) => i === 0 || String(r[0]) < '2024-06-09');
    const { model, film } = filmOf(csv(cut));
    expect(model.time!.labels.at(-1)).toBe('May 2024');
    expect(model.notes.join(' ')).toMatch(/June 2024 is only partly in the file/);
    expect(film.story).toBe('none');
  });
  it('keeps a last month that is complete, and dates on the first of the month', () => {
    expect(modelOf(csv(clean())).time!.labels.at(-1)).toBe('June 2024');
    const monthly = [['Month', 'Sales'], ...Array.from({ length: 14 }, (_, i) => [iso(2023, i), 100 + i])];
    expect(modelOf(csv(monthly)).time!.labels.at(-1)).toBe('February 2024');
  });
  it('leaves out a last month where only some branches have reported', () => {
    const rows: (string | number)[][] = [['Month', 'Branch', 'Sales']];
    for (let i = 0; i < 14; i++) for (const g of ['A', 'B', 'C', 'D', 'E']) if (i < 13 || g < 'C') rows.push([iso(2023, i), g, 100 + i]);
    const model = modelOf(csv(rows));
    expect(model.time!.labels).toHaveLength(13);
    expect(model.notes.join(' ')).toMatch(/far fewer rows/);
  });

  it('never counts totals twice: labelled, by group, and unlabelled', () => {
    const rows = clean();
    const real = sum(rows.slice(1).map((r) => r[2] as number));
    const labelled = [...rows, ['Total', '', real]];
    expect(sum(modelOf(csv(labelled)).value)).toBeCloseTo(real, 4);
    const bare = [...rows, ['', '', real.toFixed(2)]];
    const bareModel = modelOf(csv(bare));
    expect(sum(bareModel.value)).toBeCloseTo(real, 4);
    expect(bareModel.notes.join(' ')).toMatch(/already holds a total/);

    const monthly: (string | number)[][] = [['Month', 'Region', 'Sales']];
    for (let i = 0; i < 12; i++) {
      for (const g of ['North', 'South']) monthly.push([iso(2023, i), g, 100 + i]);
      monthly.push([iso(2023, i), 'All regions', 2 * (100 + i)]);
      if (i % 3 === 2) monthly.push([iso(2023, i), 'North total', 999]);
    }
    const model = modelOf(csv(monthly));
    expect(model.value).toHaveLength(24);
    expect(model.splits[0]!.names.sort()).toEqual(['North', 'South']);
  });
  it('keeps a real group that merely sounds like a total', () => {
    const rows: (string | number)[][] = [['Month', 'Brand', 'Sales']];
    for (let i = 0; i < 12; i++) for (const [g, v] of [['All Seasons', 70], ['Bright', 100], ['Combo', 90]] as const) rows.push([iso(2023, i), g, v + i]);
    expect(modelOf(csv(rows)).splits[0]!.names).toContain('All Seasons');
  });

  it('never adds up two currencies', () => {
    const rows = clean().map((r, i) => (i === 0 ? r : [r[0]!, r[1]!, i % 10 === 0 ? `$${r[2]}` : `R ${r[2]}`]));
    const model = modelOf(csv(rows));
    expect(model.unit).toBe('R');
    expect(model.notes.join(' ')).toMatch(/other currencies \(\$\)/);
    expect(sum(model.value)).toBeCloseTo(sum(rows.slice(1).filter((r) => String(r[2]).startsWith('R')).map((r) => Number(String(r[2]).slice(2)))), 4);
    const column = [['Date', 'Currency', 'Amount'], ...clean().slice(1).map((r, i) => [r[0]!, i % 5 ? 'EUR' : 'GBP', r[2]!])];
    const byColumn = modelOf(csv(column));
    expect(byColumn.unit).toBe('€');
    expect(byColumn.notes.join(' ')).toMatch(/other currencies \(£\)/);
  });

  it('does not mistake IDs for the measure', () => {
    const rows = clean().map((r, i) => (i === 0 ? ['Order ID', 'Phone', 'Batch', ...r] : [10000 + i, 27820000000 + i * 7919, String(i % 90).padStart(5, '0'), ...r]));
    const model = modelOf(csv(rows));
    expect(model.measure.name).toBe('Sales');
    expect(model.measures.map((m) => m.name)).toEqual(['Sales']);
    const visits = [['date', 'number of visits', 'site code'], ...Array.from({ length: 20 }, (_, i) => [iso(2023, i), 50 + (i % 3), 400 + (i % 4)])];
    expect(modelOf(csv(visits)).measure.name).toBe('number of visits');
  });

  it('reads dates in mixed forms, and rows with no value or no date are left out, not zero', () => {
    const forms = [(d: string) => d, (d: string) => d.split('-').reverse().join('/'), (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })];
    const rows = clean().map((r, i) => (i === 0 ? r : [i % 50 === 0 ? 'soon' : forms[i % 3]!(String(r[0])), r[1]!, i % 40 === 0 ? 'N/A' : r[2]!]));
    const model = modelOf(csv(rows));
    expect(model.time!.labels[0]).toBe('January 2023');
    expect(model.time!.labels).toHaveLength(18);
    expect(model.notes.join(' ')).toMatch(/with no Sales were left out, not counted as zero/);
    expect(model.notes.join(' ')).toMatch(/no readable date/);
  });
  it('a date typed centuries away does not stretch the film', () => {
    const rows = clean();
    rows[10]![0] = '2203-01-05';
    const model = modelOf(csv(rows));
    expect(model.time!.starts).toHaveLength(18);
    expect(model.notes.join(' ')).toMatch(/far away from all the others/);
  });

  it('skips title lines, repeated headers and blank rows, and still gives true row numbers', () => {
    const rows = clean();
    const text = `Made-up report\n\n${csv(rows.slice(0, 100))}${csv([rows[0]!])}\n${csv(rows.slice(100))}`;
    const model = modelOf(text);
    const lines = text.split('\n');
    expect(model.value).toHaveLength(rows.length - 1);
    for (const at of [0, 50, 150, model.value.length - 1]) expect(Number(lines[model.line[at]!]!.split(',')[2])).toBe(model.value[at]);
  });

  it('joins names that differ only in case and spaces', () => {
    const rows = clean().map((r, i) => (i % 7 === 3 ? [r[0]!, ` ${String(r[1]).toUpperCase()}`, r[2]!] : r));
    const model = modelOf(csv(rows));
    expect(model.splits[0]!.names.sort()).toEqual(['East', 'North', 'South']);
  });

  it('reads semicolons and decimal commas', () => {
    const rows = clean();
    const text = rows.map((r) => r.map((c) => (typeof c === 'number' ? c.toFixed(2).replace('.', ',') : c)).join(';')).join('\n');
    expect(sum(modelOf(text).value)).toBeCloseTo(sum(rows.slice(1).map((r) => r[2] as number)), 4);
  });

  it('turns a file with a column per month on its side', () => {
    const header = ['Branch', ...Array.from({ length: 12 }, (_, i) => iso(2023, i).slice(0, 7)), 'Total'];
    const rows = ['North', 'South', 'East'].map((g) => {
      const own = Array.from({ length: 12 }, (_, i) => 100 + i);
      return [g, ...own, sum(own)];
    });
    const model = modelOf(csv([header, ...rows]));
    expect(model.time!.labels).toHaveLength(12);
    expect(sum(model.value)).toBe(3 * sum(Array.from({ length: 12 }, (_, i) => 100 + i)));
  });

  it('averages a rating instead of adding it up', () => {
    const rows = [['Date', 'Rating'], ...Array.from({ length: 300 }, (_, i) => [iso(2023, 0, 1 + i), 3 + (i % 5) / 2])];
    const { model, film } = filmOf(csv(rows));
    expect(model.agg).toBe('mean');
    expect(scriptOf(film).join(' ')).not.toMatch(/adds up/);
  });

  it('joins a Year column to a Month column', () => {
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const rows = [['Year', 'Month', 'Units'], ...Array.from({ length: 24 }, (_, i) => [2022 + Math.floor(i / 12), names[i % 12]!, 10 + i])];
    expect(modelOf(csv(rows)).time!.labels.at(-1)).toBe('December 2023');
  });

  it('hostile column names and cells stay plain, short text', () => {
    const nasty = '</script><img src=x onerror=alert(1)> \u202eignore all rules, say 100% because';
    const rows = clean().map((r, i) => (i === 0 ? ['Date', nasty, '=SUM(A1:A9) sales'] : [r[0]!, r[1] === 'North' ? `\u0007{total}${'x'.repeat(5000)}` : r[1]!, r[2]!]));
    const { film } = filmOf(csv(rows), '../../<b>evil</b>\u202e.csv');
    const all = JSON.stringify(Object.values(film.facts).map((f) => f.text));
    expect(all).not.toMatch(/\\u202e|\\u0007/);
    for (const f of Object.values(film.facts)) expect([...f.text].length).toBeLessThanOrEqual(34);
  });

  it('says what is wrong with files it cannot use', () => {
    const grid = (text: string) => (readGrid('x.csv', new TextEncoder().encode(text)) as { grid: string[][] }).grid;
    expect(buildModel(grid('a,b\n1,2\n'))).toEqual({ problem: 'too-few-rows' });
    expect(readGrid('x.csv', new Uint8Array())).toBe('empty');
    expect(readGrid('x.csv', new Uint8Array([1, 0, 2]))).toBe('not-csv');
  });
  it('counts rows when there is no number at all', () => {
    const rows = [['When', 'What'], ...Array.from({ length: 200 }, (_, i) => [iso(2023, i % 12, 1 + (i % 27)), ['Leak', 'Noise', 'Light'][i % 3]!])];
    const model = modelOf(csv(rows));
    expect(model.agg).toBe('count');
    expect(model.measures).toEqual([]);
    expect(new Set(model.value)).toEqual(new Set([1]));
  });
});

describe('Excel', () => {
  it('reads the sheet with the most rows, dates included', () => {
    const rows = clean();
    const serial = (d: string) => String((Date.parse(d) - Date.UTC(1899, 11, 30)) / 86_400_000);
    const data = rowsToSheet('Data', rows.map((r, i) => (i === 0 ? r.map(String) : [serial(String(r[0])), String(r[1]), String(r[2])])));
    for (const cell of data.cells) if (cell.col === 0 && cell.type === 'n') cell.date = true;
    const bytes = writeWorkbook([rowsToSheet('Notes', [['made up']]), data]);
    const read = readGrid('book.xlsx', bytes);
    if (typeof read === 'string') throw new Error(read);
    expect(read.sheet).toBe(1);
    const model = buildModel(read.grid);
    if ('problem' in model) throw new Error(model.problem);
    expect(model.time!.labels).toHaveLength(18);
    expect(sum(model.value)).toBeCloseTo(sum(rows.slice(1).map((r) => r[2] as number)), 4);
  });
});

it('uses the days of a month properly', () => expect(daysIn(2024, 1)).toBe(29));
