// Made-up files written after the rules were frozen (commit 3a4314a), and not used to tune them.
// They are meant to be unlike the ones in dev-sets.ts: other grains, shapes, spellings and sizes.
import { csv, daysIn, iso, rng, sprinkle, type Planted } from './make';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
type Rows = (string | number)[][];

export const HELD_OUT: Planted[] = [
  {
    name: 'hotel-quarters',
    what: 'Quarterly nights fall for two years, then recover, in three towns',
    kind: 'turn',
    says: /Q[1-4] 202[12]/,
    make: (seed) => {
      const r = rng(seed + 100);
      const rows: Rows = [['Quarter', 'Town', 'Nights booked']];
      for (let i = 0; i < 16; i++) {
        for (const [g, w] of [['Bay', 1], ['Ridge', 0.7], ['Lagoon', 0.5]] as const) {
          rows.push([`Q${(i % 4) + 1} ${2020 + Math.floor(i / 4)}`, g, Math.round((i <= 7 ? 4000 - 310 * i : 1830 + 260 * (i - 7)) * w * (1 + 0.05 * r.gauss()))]);
        }
      }
      return csv(rows);
    },
  },
  {
    name: 'price-rise',
    what: 'The average price per item jumps by a sixth from week 21 of 36',
    kind: 'step',
    make: (seed) => {
      const r = rng(seed + 200);
      const rows: Rows = [['Sold on', 'Item', 'Unit price']];
      for (let i = 0; i < 36 * 7; i++) {
        for (let k = 0; k < 4; k++) rows.push([iso(2024, 0, 1 + i), r.pick(['Mug', 'Bowl', 'Plate']), `$${((i >= 20 * 7 ? 14 : 12) * (1 + 0.12 * r.gauss())).toFixed(2)}`]);
      }
      return csv(rows);
    },
  },
  {
    name: 'closed-week',
    what: 'One week with almost nothing, in amounts written like "R 1 234.50"',
    kind: 'spike',
    says: /week of 1[0-9] June 2024/,
    make: (seed) => {
      const r = rng(seed + 300);
      const rows: Rows = [['Transaction date', 'Till', 'Takings']];
      for (let i = 0; i < 40 * 7; i++) {
        for (const g of ['One', 'Two']) {
          if (i % 7 === 6) continue;
          const quiet = Math.floor(i / 7) === 24;
          const [whole, part] = (3100 * (quiet ? 0.08 : 1) * (1 + 0.12 * r.gauss())).toFixed(2).split('.');
          const spaced = whole!.length > 3 ? `${whole!.slice(0, -3)} ${whole!.slice(-3)}` : whole!;
          rows.push([iso(2024, 0, 1 + i).split('-').reverse().join('/'), g, `R ${spaced}.${part}`]);
        }
      }
      return csv(rows);
    },
  },
  {
    name: 'one-department-shrinks',
    what: 'The total falls and nearly all of the fall is Print, with totals rows and a part month to trip over',
    kind: 'driver',
    says: /Print/,
    make: (seed) => {
      const r = rng(seed + 400);
      const rows: Rows = [['Date', 'Department', 'Revenue']];
      for (let i = 0; i < 21; i++) {
        const level: Record<string, number> = { Print: 26000 - 900 * i, Audio: 12000, Video: 15000, Events: 9000, Licences: 7000 };
        let sum = 0;
        for (const g of Object.keys(level)) {
          for (const [d, v] of sprinkle(r, 2023, i, level[g]! * (1 + 0.05 * r.gauss()), 6)) {
            if (i === 20 && Number(d.slice(8)) > 11) continue;
            sum += v;
            rows.push([d, g, v]);
          }
        }
        rows.push([iso(2023, i, daysIn(2023, i)), 'Total', Math.round(sum * 100) / 100]);
      }
      return csv(rows);
    },
  },
  {
    name: 'rail-passes-bus',
    what: 'Bus leads five kinds of transport and shrinks; Rail grows past it. Semicolons and decimal commas',
    kind: 'crossover',
    says: /Rail/,
    make: (seed) => {
      const r = rng(seed + 500);
      const lines = ['Datum;Mode;Trips (thousand)'];
      for (let i = 0; i < 40; i++) {
        const level: Record<string, number> = { Bus: 90 - 1.1 * i, Rail: 48 + 1.0 * i, Bike: 20 + 0.1 * i, Ferry: 9, Taxi: 14 };
        for (const g of Object.keys(level)) lines.push(`${iso(2021, i).split('-').reverse().join('.')};${g};${(level[g]! * (1 + 0.05 * r.gauss())).toFixed(1).replace('.', ',')}`);
      }
      return lines.join('\r\n');
    },
  },
  {
    name: 'warm-summers',
    what: 'July is the top month over five growing years, with June and August close behind',
    kind: 'season',
    says: /July/,
    make: (seed) => {
      const r = rng(seed + 600);
      const shape = [0.7, 0.72, 0.85, 1, 1.1, 1.28, 1.5, 1.32, 1.1, 0.95, 0.78, 0.7];
      const rows: Rows = [['Month', 'Site', 'Visitors']];
      for (let i = 0; i < 60; i++) {
        for (const g of ['Garden', 'Museum', 'Pier']) rows.push([`${MONTHS[i % 12]} ${2019 + Math.floor(i / 12)}`, g, Math.round(8000 * shape[i % 12]! * (1 + 0.006 * i) * (1 + 0.06 * r.gauss()))]);
      }
      return csv(rows);
    },
  },
  {
    name: 'quiet-sundays',
    what: 'All days alike but Sunday, which runs at half',
    kind: 'weekday',
    says: /Sunday/,
    make: (seed) => {
      const r = rng(seed + 700);
      const rows: Rows = [['day', 'parcels']];
      for (let i = 0; i < 26 * 7; i++) rows.push([iso(2024, 0, 1 + i), Math.round(340 * (i % 7 === 6 ? 0.5 : 1) * (1 + 0.1 * r.gauss()))]);
      return csv(rows);
    },
  },
  {
    name: 'mostly-potholes',
    what: 'No dates and no numbers: more than half of the reports are potholes',
    kind: 'dominant',
    says: /Pothole/,
    make: (seed) => {
      const r = rng(seed + 800);
      const rows: Rows = [['Ref', 'Type', 'Reported by']];
      for (let i = 0; i < 420; i++) rows.push([`MR-${2000 + i}`, r() < 0.55 ? 'Pothole' : r.pick(['Street light', 'Litter', 'Noise', 'Signage']), r.pick(['App', 'Phone', 'Web'])]);
      return csv(rows);
    },
  },
  {
    name: 'long-decline',
    what: 'A slow fall over 29 years, one row a year',
    kind: 'trend',
    make: (seed) => {
      const r = rng(seed + 900);
      const rows: Rows = [['Year', 'Landline accounts sold']];
      for (let i = 0; i < 29; i++) rows.push([1995 + i, Math.round((52000 - 1150 * i) * (1 + 0.05 * r.gauss()))]);
      return csv(rows);
    },
  },
  {
    name: 'slow-courier',
    what: 'One of six couriers takes about a third longer, and the times are skewed',
    kind: 'gap',
    says: /Magpie/,
    make: (seed) => {
      const r = rng(seed + 1000);
      const rows: Rows = [['Parcel id', 'Courier', 'Delivery duration (hours)']];
      for (let i = 0; i < 700; i++) {
        const g = r.pick(['Heron', 'Swift', 'Wren', 'Kestrel', 'Magpie', 'Owl']);
        rows.push([500000 + i, g, ((g === 'Magpie' ? 33 : 25) * Math.exp(0.35 * r.gauss())).toFixed(1)]);
      }
      return csv(rows);
    },
  },
  {
    name: 'growth-stalls',
    what: 'Weekly sign-ups climb for 30 weeks and then level off for 22',
    kind: 'bend',
    make: (seed) => {
      const r = rng(seed + 1100);
      const rows: Rows = [['Week of', 'New sign-ups']];
      for (let i = 0; i < 52; i++) rows.push([iso(2023, 0, 2 + 7 * i), Math.round((300 + 24 * Math.min(i, 30)) * (1 + 0.06 * r.gauss()))]);
      return csv(rows);
    },
  },
  {
    name: 'peak-under-a-season',
    what: 'Four years that rise and then fall for good, with a mild summer season on top',
    kind: 'turn',
    says: /2022|2023/,
    make: (seed) => {
      const r = rng(seed + 1200);
      const rows: Rows = [['Date', 'Amount (USD)']];
      for (let i = 0; i < 48; i++) {
        const level = i <= 25 ? 20000 + 1100 * i : 47500 - 1250 * (i - 25);
        const summer = 1 + 0.1 * Math.sin((2 * Math.PI * ((i % 12) - 3)) / 12);
        for (const [d, v] of sprinkle(r, 2021, i, level * summer * (1 + 0.04 * r.gauss()), 9)) rows.push([d, v]);
      }
      return csv(rows);
    },
  },
  {
    name: 'nothing-wide',
    what: 'Nothing: a wide file, a column per month, plain noise',
    kind: 'none',
    make: (seed) => {
      const r = rng(seed + 1300);
      const rows: Rows = [['Depot', ...Array.from({ length: 15 }, (_, i) => `${MONTHS[i % 12]}-${23 + Math.floor(i / 12)}`)]];
      for (const g of ['Alpha', 'Bravo', 'Cedar', 'Delta', 'Echo', 'Fern']) rows.push([g, ...Array.from({ length: 15 }, () => Math.round(700 * (1 + 0.12 * r.gauss())))]);
      return csv(rows);
    },
  },
  {
    name: 'nothing-long-tail',
    what: 'Nothing: no dates, amounts with a long tail, eight equal groups',
    kind: 'none',
    make: (seed) => {
      const r = rng(seed + 1400);
      const rows: Rows = [['Claim no', 'Office', 'Amount']];
      for (let i = 0; i < 480; i++) rows.push([31000 + i, r.pick(['Aster', 'Briar', 'Clover', 'Daisy', 'Elder', 'Fennel', 'Gorse', 'Hazel']), (400 * Math.exp(0.9 * r.gauss())).toFixed(2)]);
      return csv(rows);
    },
  },
  {
    name: 'nothing-sticky',
    what: 'Nothing planted: weekly noise that drifts, where each week resembles the last',
    kind: 'none',
    make: (seed) => {
      const r = rng(seed + 1500);
      const rows: Rows = [['week', 'queue length']];
      let drift = 0;
      for (let i = 0; i < 60; i++) {
        drift = 0.6 * drift + r.gauss();
        rows.push([iso(2023, 0, 2 + 7 * i), Math.round(200 * (1 + 0.06 * drift))]);
      }
      return csv(rows);
    },
  },
  {
    name: 'nothing-scores',
    what: 'Nothing: survey scores from one to five, the same everywhere all year',
    kind: 'none',
    make: (seed) => {
      const r = rng(seed + 1600);
      const rows: Rows = [['Submitted', 'Team', 'Score']];
      for (let i = 0; i < 500; i++) rows.push([iso(2024, 0, 1 + Math.floor(r() * 366)), r.pick(['Red', 'Blue', 'Green', 'Gold']), 1 + Math.floor(r() * 5)]);
      return csv(rows);
    },
  },
];
