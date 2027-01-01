// Made-up payments with planted mistakes, for the acceptance tests of change 0022. Not a test file itself.
import type { Frame } from '../../../src/learn/frame';
import { seeded } from '../../../src/learn/random';
import { category, numbers } from '../0011-local-ml/helpers';

const CATEGORIES = ['Travel', 'Software', 'Rent', 'Fuel', 'Food', 'Repairs', 'Legal', 'Courier'];
const TEAMS = ['Ops', 'Sales', 'HR', 'IT', 'Finance'];

/** Each of 60 suppliers has its own usual amount, one category and a usual team. `mistakes` rows get one thing wrong. */
export function payments(rows: number, mistakes: number, seed: number): { frame: Frame; planted: Map<number, 'amount' | 'category'> } {
  const random = seeded(seed);
  const normal = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
  const suppliers = Array.from({ length: 60 }, () => ({
    middle: 3 + random() * 6, spread: 0.1 + random() * 0.35, category: CATEGORIES[Math.floor(random() * 8)]!, team: TEAMS[Math.floor(random() * 5)]!,
  }));
  const who = Array.from({ length: rows }, () => Math.floor(random() * random() * 60));
  const what = who.map((s) => suppliers[s]!.category);
  const team = who.map((s) => (random() < 0.8 ? suppliers[s]!.team : TEAMS[Math.floor(random() * 5)]!));
  const amount = who.map((s) => Math.exp(suppliers[s]!.middle + suppliers[s]!.spread * normal()));
  const day = who.map(() => 1_767_225_600 + Math.floor(random() * 365) * 86_400);
  const planted = new Map<number, 'amount' | 'category'>();
  while (planted.size < mistakes) {
    const row = Math.floor(random() * rows);
    if (planted.has(row)) continue;
    if (planted.size % 2) {
      amount[row] = amount[row]! * (random() < 0.5 ? 10 : 0.1);
      planted.set(row, 'amount');
    } else {
      const other = CATEGORIES.filter((c) => c !== what[row]);
      what[row] = other[Math.floor(random() * other.length)]!;
      planted.set(row, 'category');
    }
  }
  return {
    frame: { rows, columns: [category('supplier', who.map((s) => `Supplier ${s}`)), category('category', what), category('team', team), numbers('amount', amount), numbers('paid on', day, 'date')] },
    planted,
  };
}
