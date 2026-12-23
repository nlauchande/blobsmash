// The made-up files the rules were tuned on. See held-out-sets.ts for the others.
import { csv, iso, rng, sprinkle, type Planted } from './make';

const REGIONS = ['Harbour', 'Hilltop', 'Riverside', 'Old Town'];

export const DEV: Planted[] = [
  {
    name: 'rise-then-fall',
    what: 'Monthly sales climb to September 2023, then fall',
    kind: 'turn',
    says: /(Aug|Sep|Oct)\w* 2023/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Date', 'Region', 'Sales']];
      for (let i = 0; i < 24; i++) {
        const base = i <= 8 ? 40000 + 5000 * i : 80000 - 3000 * (i - 8);
        for (const g of REGIONS) for (const [d, v] of sprinkle(r, 2023, i, (base / 4) * (1 + 0.05 * r.gauss()), 6)) rows.push([d, g, v]);
      }
      return csv(rows);
    },
  },
  {
    name: 'fall-then-recover',
    what: 'Weekly orders fall to week 14 of 30, then climb back',
    kind: 'turn',
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['week_start', 'orders']];
      for (let i = 0; i < 30; i++) rows.push([iso(2024, 0, 1 + 7 * i), Math.round((i <= 14 ? 900 - 35 * i : 410 + 32 * (i - 14)) * (1 + 0.04 * r.gauss()))]);
      return csv(rows);
    },
  },
  {
    name: 'sudden-drop',
    what: 'A steady level that drops by a third in June 2024 and stays there',
    kind: 'step',
    says: /June 2024/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Month', 'Plan', 'Active users']];
      for (let i = 0; i < 28; i++) for (const [g, w] of [['Basic', 0.5], ['Team', 0.3], ['Plus', 0.2]] as const) rows.push([iso(2023, i).slice(0, 7), g, Math.round(12000 * w * (i >= 17 ? 0.66 : 1) * (1 + 0.04 * r.gauss()))]);
      return csv(rows);
    },
  },
  {
    name: 'one-group-drives-growth',
    what: 'The total grows, and nearly all of it is Online',
    kind: 'driver',
    says: /Online/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['date', 'channel', 'revenue']];
      for (let i = 0; i < 24; i++) {
        const level: Record<string, number> = { Shop: 30000, Phone: 14000, Market: 11000, Online: 6000 + 1900 * i };
        for (const g of Object.keys(level)) for (const [d, v] of sprinkle(r, 2023, i, level[g]! * (1 + 0.05 * r.gauss()), 5)) rows.push([d, g, v]);
      }
      return csv(rows);
    },
  },
  {
    name: 'growth-hides-a-fall',
    what: 'The total grows, but only through Wholesale; everything else shrinks',
    kind: 'driver',
    says: /Wholesale/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Month', 'Segment', 'Amount']];
      for (let i = 0; i < 30; i++) {
        const level: Record<string, number> = { Wholesale: 20000 + 2200 * i, Retail: 30000 - 350 * i, Events: 18000 - 200 * i };
        for (const g of Object.keys(level)) rows.push([iso(2022, 6 + i), g, Math.round(level[g]! * (1 + 0.04 * r.gauss()))]);
      }
      return csv(rows);
    },
  },
  {
    name: 'one-wild-month',
    what: 'Flat, except March 2024 at three times the usual, spread over many rows',
    kind: 'spike',
    says: /March 2024/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Date', 'Site', 'Visits']];
      for (let i = 0; i < 20; i++) for (const g of ['North gate', 'South gate']) for (const [d, v] of sprinkle(r, 2023, i, 5000 * (i === 14 ? 3 : 1) * (1 + 0.06 * r.gauss()), 8)) rows.push([d, g, Math.round(v)]);
      return csv(rows);
    },
  },
  {
    name: 'one-wild-row',
    what: 'One row in October 2023 with two extra zeros',
    kind: 'spike',
    says: /October 2023/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Date', 'Category', 'Spend']];
      for (let i = 0; i < 18; i++) for (const g of ['Fuel', 'Parts', 'Tools']) for (const [d, v] of sprinkle(r, 2023, i, 3000 * (1 + 0.08 * r.gauss()), 5)) rows.push([d, g, v]);
      const at = rows.findIndex((x) => String(x[0]).startsWith('2023-10'));
      rows[at]![2] = Number(rows[at]![2]) * 100;
      return csv(rows);
    },
  },
  {
    name: 'new-leader',
    what: 'Tea starts far ahead; Coffee passes it in the middle of 2023',
    kind: 'crossover',
    says: /Coffee/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['month', 'drink', 'cups_sold']];
      for (let i = 0; i < 24; i++) {
        const level: Record<string, number> = { Tea: 9000 - 190 * i, Coffee: 4200 + 200 * i, Juice: 2500 };
        for (const g of Object.keys(level)) rows.push([iso(2022, 6 + i), g, Math.round(level[g]! * (1 + 0.04 * r.gauss()))]);
      }
      return csv(rows);
    },
  },
  {
    name: 'every-december',
    what: 'December stands far out every year, over three full years',
    kind: 'season',
    says: /December/,
    make: (seed) => {
      const r = rng(seed);
      const shape = [0.85, 0.8, 0.95, 1, 1, 0.98, 1, 0.95, 1, 1.05, 1.2, 1.75];
      const rows: (string | number)[][] = [['Date', 'Turnover']];
      for (let i = 0; i < 36; i++) for (const [d, v] of sprinkle(r, 2021, i, 50000 * shape[i % 12]! * (1 + 0.004 * i) * (1 + 0.05 * r.gauss()), 12)) rows.push([d, v]);
      return csv(rows);
    },
  },
  {
    name: 'busy-saturdays',
    what: 'Saturdays run at about twice the other days',
    kind: 'weekday',
    says: /Saturday/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['date', 'tickets']];
      for (let i = 0; i < 150; i++) {
        const day = (i + 0) % 7; // 1 January 2024 is a Monday
        rows.push([iso(2024, 0, 1 + i), Math.round(200 * (day === 5 ? 2 : day === 6 ? 1.2 : 1) * (1 + 0.1 * r.gauss()))]);
      }
      return csv(rows);
    },
  },
  {
    name: 'steady-growth',
    what: 'Slow growth all the way, every group alike',
    kind: 'trend',
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Month', 'Region', 'Income']];
      for (let i = 0; i < 24; i++) for (const g of REGIONS) rows.push([iso(2023, i), g, Math.round((20000 + 420 * i) * (1 + 0.04 * r.gauss()))]);
      return csv(rows);
    },
  },
  {
    name: 'one-big-customer',
    what: 'No dates; one of six customers holds more than half',
    kind: 'dominant',
    says: /Zephyr/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Invoice no', 'Customer', 'Amount']];
      for (let i = 0; i < 300; i++) {
        const g = r() < 0.5 ? 'Zephyr' : r.pick(['Amble', 'Birch', 'Cobalt', 'Dune', 'Ember']);
        rows.push([70000 + i, g, Math.round((g === 'Zephyr' ? 1300 : 1000) * (0.5 + r()) * 100) / 100]);
      }
      return csv(rows);
    },
  },
  {
    name: 'one-low-rating',
    what: 'Four branches with the same average rating, and one well below',
    kind: 'gap',
    says: /Lakeside/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Date', 'Branch', 'Rating']];
      for (let i = 0; i < 600; i++) {
        const g = r.pick([...REGIONS, 'Lakeside']);
        rows.push([iso(2024, 0, 1 + Math.floor(i / 2)), g, Math.max(1, Math.min(5, (g === 'Lakeside' ? 3.1 : 4.2) + 0.5 * r.gauss())).toFixed(1)]);
      }
      return csv(rows);
    },
  },
  {
    name: 'two-cancel-out',
    what: 'A flat total, while Paper falls and Digital rises, without ever trading places',
    kind: 'offset',
    says: /Digital[^]*Paper|Paper[^]*Digital/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Month', 'Format', 'Copies sold']];
      for (let i = 0; i < 24; i++) {
        const level: Record<string, number> = { Paper: 9000 - 130 * i, Digital: 1500 + 130 * i, Audio: 2000 };
        for (const g of Object.keys(level)) rows.push([iso(2023, i), g, Math.round(level[g]! * (1 + 0.03 * r.gauss()))]);
      }
      return csv(rows);
    },
  },
  {
    name: 'late-take-off',
    what: 'Flat for a year and a half, then a climb from July 2023',
    kind: 'bend',
    says: /(May|June|July|August|September) 2023/,
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Month', 'Members']];
      for (let i = 0; i < 32; i++) rows.push([iso(2022, i), Math.round((5000 + (i > 17 ? 420 * (i - 17) : 0)) * (1 + 0.03 * r.gauss()))]);
      return csv(rows);
    },
  },
  {
    name: 'flat-noise',
    what: 'Nothing: a flat level with ordinary ups and downs',
    kind: 'none',
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Date', 'Region', 'Sales']];
      for (let i = 0; i < 24; i++) for (const g of REGIONS) for (const [d, v] of sprinkle(r, 2023, i, 10000 * (1 + 0.1 * r.gauss()), 4)) rows.push([d, g, v]);
      return csv(rows);
    },
  },
  {
    name: 'noisy-days',
    what: 'Nothing: 90 days of heavy, shapeless noise',
    kind: 'none',
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['day', 'calls']];
      for (let i = 0; i < 90; i++) rows.push([iso(2024, 0, 1 + i), Math.round(120 + 30 * r.gauss())]);
      return csv(rows);
    },
  },
  {
    name: 'even-groups',
    what: 'Nothing: no dates, five groups that are all alike',
    kind: 'none',
    make: (seed) => {
      const r = rng(seed);
      const rows: (string | number)[][] = [['Team', 'Units']];
      for (let i = 0; i < 250; i++) rows.push([r.pick(['Red', 'Blue', 'Green', 'Grey', 'Gold']), Math.round(50 + 12 * r.gauss())]);
      return csv(rows);
    },
  },
];
