import { defineConfig } from 'vitest/config';
import viteConfig from './vite.config';

/**
 * Acceptance tests of approved changes, run by `python scripts/gate.py test`, which passes
 * the change folders to run. `npm test` uses vite.config.ts and skips tests/acceptance/,
 * because a draft change's tests are expected to fail until it is built. The `test` block
 * is replaced, not merged, so that skip does not apply here.
 */
export default defineConfig({
  ...viteConfig,
  test: { include: ['tests/acceptance/**/*.test.ts'] },
});
