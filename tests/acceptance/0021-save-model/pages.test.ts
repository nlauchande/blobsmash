// Acceptance tests for change 0021: where a saved model is opened and saved. Row 7 of spec.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (...parts: string[]) => readFileSync(join(import.meta.dirname, '..', '..', '..', ...parts), 'utf8');

describe('Predict a column', () => {
  it('opens a saved model from the first screen, and says what the file holds beside the save button', () => {
    const page = read('learn.html');
    const drop = /<section class="drop" id="drop"[\s\S]*?<\/section>/.exec(page)?.[0] ?? '';
    expect(drop).toMatch(/<button[^>]*id="open-model"[^>]*>Open a saved model<\/button>/);
    expect(page).toMatch(/<button[^>]*id="save-model"[^>]*>Save this model<\/button>/);
    expect(page).toMatch(/id="model-holds"/);
  });
});
