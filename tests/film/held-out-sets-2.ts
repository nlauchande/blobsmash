// A second set of made-up files, written after the rules were frozen for the second time and never
// used to tune them. The first set (held-out-sets.ts) had been looked at by then.
import { csv, iso, rng, sprinkle, type Planted } from './make';

type Rows = (string | number)[][];

export const HELD_OUT_2: Planted[] = [
  {
    name: 'pool-visits',
    what: 'Daily visits for 11 weeks that rise to the middle and fall again, three pools',
    kind: 'turn',
    make: (seed) => {
      const r = rng(seed + 5100);
      const rows: Rows = [['Visit date', 'Pool', 'Visits']];
      for (let i = 0; i < 77; i++) for (const g of ['Lane', 'Splash', 'Deep']) rows.push([iso(2024, 4, 6 + i), g, Math.max(0, Math.round((60 + 55 * (1 - Math.abs(i - 38) / 38)) * (1 + 0.12 * r.gauss())))]);
      return csv(rows);
    },
  },
  {
    name: 'complaints-jump',
    what: 'No numbers: one row per complaint, and twice as many a month from February 2024',
    kind: 'step',
    says: /February 2024|January 2024|March 2024/,
    make: (seed) => {
      const r = rng(seed + 5200);
      const rows: Rows = [['Case ref', 'Received', 'Topic']];
      let ref = 9000;
      for (let i = 0; i < 26; i++) for (let k = 0; k < Math.round((i >= 13 ? 82 : 41) * (1 + 0.08 * r.gauss())); k++) rows.push([`C${ref++}`, iso(2023, i, 1 + Math.floor(r() * 28)), r.pick(['Billing', 'Delay', 'Damage'])]);
      return csv(rows);
    },
  },
  {
    name: 'one-hot-day',
    what: 'Power use over 50 days with a single day at more than twice the usual',
    kind: 'spike',
    says: /23 (Aug|August)/,
    make: (seed) => {
      const r = rng(seed + 5300);
      const rows: Rows = [['Date', 'kWh']];
      for (let i = 0; i < 50; i++) rows.push([iso(2024, 7, 1 + i), (31 * (i === 22 ? 2.4 : 1) * (1 + 0.09 * r.gauss())).toFixed(1)]);
      return csv(rows);
    },
  },
  {
    name: 'one-route-grows',
    what: 'Eight routes; the total grows by a third and nearly all of it is the smallest route at the start',
    kind: 'driver',
    says: /Night line/,
    make: (seed) => {
      const r = rng(seed + 5400);
      const names = ['Airport', 'Beach', 'Campus', 'Docks', 'Estate', 'Forest', 'Garden'];
      const rows: Rows = [['Month', 'Route', 'Fares (EUR)']];
      for (let i = 0; i < 20; i++) {
        names.forEach((g, k) => rows.push([iso(2023, i).slice(0, 7), g, `€${Math.round((9000 - 500 * k) * (1 + 0.05 * r.gauss())).toLocaleString('en')}`]));
        rows.push([iso(2023, i).slice(0, 7), 'Night line', `€${Math.round((2500 + 1150 * i) * (1 + 0.05 * r.gauss())).toLocaleString('en')}`]);
      }
      return csv(rows);
    },
  },
  {
    name: 'streaming-overtakes',
    what: 'Two products only; the older one shrinks and the newer passes it late in the file',
    kind: 'crossover',
    says: /Stream/,
    make: (seed) => {
      const r = rng(seed + 5500);
      const rows: Rows = [['Quarter', 'Product', 'Revenue ($)']];
      for (let i = 0; i < 20; i++) for (const [g, v] of [['Disc', 800 - 24 * i], ['Stream', 180 + 26 * i]] as const) rows.push([`${2019 + Math.floor(i / 4)}-Q${(i % 4) + 1}`, g, Math.round(v * 1000 * (1 + 0.04 * r.gauss()))]);
      return csv(rows);
    },
  },
  {
    name: 'winter-heating',
    what: 'Heating bills that peak each January, over four years, with refunds and a falling trend',
    kind: 'season',
    says: /January/,
    make: (seed) => {
      const r = rng(seed + 5600);
      const rows: Rows = [['Billed', 'Building', 'Heating cost']];
      for (let i = 0; i < 48; i++) for (const g of ['East block', 'West block']) rows.push([iso(2020, i, 5), g, Math.round(900 * (1 + 0.55 * Math.cos((2 * Math.PI * (i % 12)) / 12)) * (1 - 0.005 * i) * (1 + 0.05 * r.gauss()))]);
      return csv(rows);
    },
  },
  {
    name: 'one-machine-wears',
    what: 'Average error rate, five machines, one of them at double the rest',
    kind: 'gap',
    says: /M4/,
    make: (seed) => {
      const r = rng(seed + 5700);
      const rows: Rows = [['Shift date', 'Machine', 'Error rate']];
      for (let i = 0; i < 90; i++) for (const g of ['M1', 'M2', 'M3', 'M4', 'M5']) rows.push([iso(2024, 1, 1 + i), g, `${Math.max(0, (g === 'M4' ? 4.4 : 2.2) + 0.7 * r.gauss()).toFixed(1)}%`]);
      return csv(rows);
    },
  },
  {
    name: 'one-crop',
    what: 'A small file, 40 rows, no dates: Maize is two thirds of the harvest',
    kind: 'dominant',
    says: /Maize/,
    make: (seed) => {
      const r = rng(seed + 5800);
      const rows: Rows = [['Plot', 'Crop', 'Tonnes']];
      for (let i = 0; i < 40; i++) {
        const g = i % 2 ? 'Maize' : (['Beans', 'Squash', 'Rice', 'Millet'][(i / 2) % 4] as string);
        rows.push([`P${i + 1}`, g, ((g === 'Maize' ? 9 : 4.5) * (0.7 + 0.6 * r())).toFixed(2)]);
      }
      return csv(rows);
    },
  },
  {
    name: 'falls-then-flattens',
    what: 'Waiting times fall for 14 months, then stay level for 12',
    kind: 'bend',
    make: (seed) => {
      const r = rng(seed + 5900);
      const rows: Rows = [['Month', 'Clinic', 'Average wait (min)']];
      for (let i = 0; i < 26; i++) for (const g of ['Upper', 'Lower', 'Market']) rows.push([iso(2022, 3 + i), g, (62 - 2.4 * Math.min(i, 14) + 1.5 * r.gauss()).toFixed(1)]);
      return csv(rows);
    },
  },
  {
    name: 'slow-climb-noisy',
    what: 'Donations that grow by two fifths over three years, under heavy noise',
    kind: 'trend',
    make: (seed) => {
      const r = rng(seed + 6000);
      const rows: Rows = [['Gift date', 'Amount']];
      for (let i = 0; i < 36; i++) for (const [d, v] of sprinkle(r, 2021, i, 7000 * (1 + (0.4 * i) / 35) * (1 + 0.1 * r.gauss()), 11)) rows.push([d, `£${v.toFixed(2)}`]);
      return csv(rows);
    },
  },
  {
    name: 'nothing-many-groups',
    what: 'Nothing: 30 months, twelve groups, two ways to split them',
    kind: 'none',
    make: (seed) => {
      const r = rng(seed + 6100);
      const rows: Rows = [['Month', 'Office', 'Grade', 'Hours']];
      for (let i = 0; i < 30; i++) for (let g = 0; g < 12; g++) rows.push([iso(2022, i), `Office ${'ABCDEFGHIJKL'[g]}`, ['Junior', 'Middle', 'Senior'][g % 3]!, Math.round(160 * (1 + 0.15 * r.gauss()))]);
      return csv(rows);
    },
  },
  {
    name: 'nothing-few-years',
    what: 'Nothing: ten years, one row each, ordinary wobble',
    kind: 'none',
    make: (seed) => {
      const r = rng(seed + 6200);
      return csv([['Year', 'Rainfall mm'], ...Array.from({ length: 10 }, (_, i) => [2014 + i, Math.round(620 * (1 + 0.12 * r.gauss()))])]);
    },
  },
  {
    name: 'nothing-with-gaps',
    what: 'Nothing: 40 weeks with some weeks missing and blank cells',
    kind: 'none',
    make: (seed) => {
      const r = rng(seed + 6300);
      const rows: Rows = [['Week commencing', 'Shop', 'Sales']];
      for (let i = 0; i < 40; i++) if (r() > 0.12) for (const g of ['High St', 'Station']) rows.push([iso(2024, 0, 1 + 7 * i), g, r() < 0.08 ? '' : Math.round(2400 * (1 + 0.1 * r.gauss()))]);
      return csv(rows);
    },
  },
];
