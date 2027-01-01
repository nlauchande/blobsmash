// Acceptance tests for change 0022: the page, and where things load. Row 7 of spec.md.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');

describe('odd rows page', () => {
  it('is built, links home and is linked from it, works in a worker, and adds no dependency', () => {
    const page = read('odd.html');
    expect(read('vite.config.ts')).toMatch(/odd: join\(import\.meta\.dirname, 'odd\.html'\)/);
    expect(page).toMatch(/<a class="back" href="\.\/">← All tasks<\/a>/);
    expect(page).toMatch(/<h1>Find odd rows\.<\/h1>/);
    expect(page).toMatch(/worth a look/i);
    expect(page).not.toMatch(/fraud|anomal/i);
    const nav = /<nav class="tasks" aria-label="Tasks">([\s\S]*?)<\/nav>/.exec(read('index.html'))?.[1] ?? '';
    expect(nav).toMatch(/<a href="\.\/odd\.html">[\s\S]*?Find odd rows/);

    const main = read('src', 'odd', 'main.ts');
    expect(main).toMatch(/new Worker\(new URL\('\.\/worker\.ts', import\.meta\.url\)/);
    expect(main).not.toMatch(/^import (?!type)[^;]*from '(?:\.\/find|\.\.\/learn\/(?:trees|encode|train))'/m);
    for (const name of readdirSync(join(ROOT, 'src', 'odd')).filter((n) => n.endsWith('.ts'))) {
      expect(read('src', 'odd', name), name).not.toMatch(/^(?:import|export|\}).*\bfrom ['"][^.]|^import ['"][^.]|import\(['"][^.]/m);
    }
  });
});
