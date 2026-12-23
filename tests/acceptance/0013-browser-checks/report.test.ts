// Acceptance tests for change 0013: the committed browser report. Rows 1 to 6 of spec.md.
// The checks themselves need browsers and run with `node run.mjs` in tests/browsers/.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const FOLDER = join(ROOT, 'tests', 'browsers');
const load = (name: string) => import(join(FOLDER, 'lib', name));
const { COLUMNS } = await load('columns.mjs');
const { KNOWN, UNSETTLED, verdict } = await load('known.mjs');
const { render, readNotes } = await load('report.mjs');

interface Cell {
  status: string;
  runs: { status: string }[];
}
const results: { versions: Record<string, string>; checks: { id: string; cells: Record<string, Cell> }[] } = JSON.parse(
  readFileSync(join(FOLDER, 'report', 'results.json'), 'utf8'),
);
const report = readFileSync(join(FOLDER, 'report', 'REPORT.md'), 'utf8');

describe('the browser report', () => {
  it('covers every tool in every browser, and names whatever is not settled', () => {
    const columns = Object.keys(COLUMNS);
    // A break is only reported on three runs, with the Chromium control run as often.
    const confirmed = new Set(KNOWN.flatMap((k: { checks: string[] }) => k.checks));
    expect(columns).toEqual(expect.arrayContaining(['chromium', 'firefox', 'webkit']));
    expect(Object.keys(results.versions).sort()).toEqual([...columns].sort());
    for (const tool of ['filter', 'match', 'combine', 'home', 'platform']) {
      expect(results.checks.some((c) => c.id.startsWith(`${tool}/`)), tool).toBe(true);
    }
    for (const { id, cells } of results.checks) {
      for (const column of columns) {
        const cell = cells[column];
        expect(cell?.runs.length ?? 0, `${id} in ${column}`).toBeGreaterThanOrEqual(confirmed.has(id) ? 3 : 1);
        if (UNSETTLED.some((u: { check: string; column: string }) => u.check === id && u.column === column)) {
          expect(cell!.status, `${id} in ${column}`).toBe('mixed');
          expect(report).toContain('## Failed at times, cause not found');
          continue;
        }
        expect(['works', 'known break', 'not testable'], `${id} in ${column}`).toContain(cell!.status);
        expect(new Set(cell!.runs.map((r) => r.status)), `${id} in ${column}`).toEqual(new Set([cell!.status]));
      }
    }
  });

  it('has a row for every check in the code', () => {
    const ids = new Set(results.checks.map((c) => c.id));
    const named = readdirSync(join(FOLDER, 'checks')).flatMap((file) =>
      [...readFileSync(join(FOLDER, 'checks', file), 'utf8').matchAll(/^\s*check\(\s*'([^']+)'/gm)].map((m) => m[1]!),
    );
    expect(named.length).toBeGreaterThan(20);
    expect(named.filter((id) => !ids.has(id))).toEqual([]);
  });

  it('is rendered from the JSON, the known breaks and the notes', () => {
    expect(report).toBe(render(results, readNotes()));
  });

  it('explains every known break, and says when Chromium has it too', () => {
    for (const known of KNOWN) {
      for (const field of ['title', 'seen', 'cause', 'sure', 'fix']) expect(known[field], `${known.id}: ${field}`).toBeTruthy();
      expect(known.exact.length).toBeGreaterThan(0);
      expect(report).toContain(known.title);
      for (const place of known.causeAt) {
        const [file, line] = place.split(':');
        expect(existsSync(join(ROOT, file)), place).toBe(true);
        expect(readFileSync(join(ROOT, file), 'utf8').split('\n').length, place).toBeGreaterThanOrEqual(Number(line));
      }
      for (const id of known.checks) {
        const { cells } = results.checks.find((c) => c.id === id)!;
        if (known.columns.includes('chromium')) expect(known.sure).toContain('Chromium included');
        else expect(cells.chromium!.status, id).toBe('works');
        for (const column of known.columns) {
          // At least three runs showed this very break, even where another failure turned up as well.
          expect(cells[column]!.runs.filter((r) => r.status === 'known break').length, `${id} in ${column}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
    const listed = new Set(KNOWN.flatMap((k: { checks: string[]; columns: string[] }) => k.checks.flatMap((c) => k.columns.map((b) => `${c} ${b}`))));
    for (const { id, cells } of results.checks) {
      for (const [column, cell] of Object.entries(cells)) if (cell.status === 'known break') expect(listed).toContain(`${id} ${column}`);
    }
  });

  it('flags a known break that starts to work or fails in another way', () => {
    const [known] = KNOWN;
    expect(verdict(known, 'waiting for .file__thumb canvas')).toBe('known break');
    expect(verdict(known, 'net::ERR_CONNECTION_REFUSED')).toBe('broken');
    expect(verdict(known, undefined)).toBe('fixed');
    expect(verdict(undefined, undefined)).toBe('works');
    expect(verdict(undefined, 'anything')).toBe('broken');
  });

  it("is plain about what Playwright's builds don't prove", () => {
    for (const heading of ['## App bugs', "## Limits of Playwright's builds", '## Mistakes in the checks', '## To try by hand on a Mac and an iPhone']) {
      expect(report).toContain(heading);
    }
    expect(report).toMatch(/isn't Safari/);
  });
});
