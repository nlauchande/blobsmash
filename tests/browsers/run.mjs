// Runs the checks in every browser and writes report/results.json and report/REPORT.md.
//
//   node run.mjs                            everything, three times each
//   node run.mjs --install                  get the browser builds first
//   node run.mjs --columns=webkit --only=filter --repeat=1 --no-report
//   node run.mjs --pass=2 --known           add runs of the known breaks' checks to earlier results
//   node run.mjs --report-only              rebuild the report from the last runs
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { COLUMNS, CURRENT } from './lib/columns.mjs';
import { writeReport } from './lib/report.mjs';

const HERE = import.meta.dirname;
const ROOT = join(HERE, '..', '..');
const OUT = process.env.CHECKS_OUT ?? join(HERE, '.out');
const BROWSERS = process.env.CHECKS_BROWSERS ?? join(HERE, '.browsers');
const flag = (name) => process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))?.replace(/^[^=]*=?/, '');
const list = (value, all) => (value ? value.split(',') : all);
const files = readdirSync(join(HERE, 'checks')).map((f) => f.replace('.checks.mjs', ''));
const columns = list(flag('columns'), Object.keys(COLUMNS));
const only = list(flag('only'), process.argv.includes('--known') ? ['combine', 'offline', 'pages'] : files);
const repeat = Number(flag('repeat') || 3);
const pass = flag('pass') || '1';

const run = (command, args, options) => spawnSync(command, args, { stdio: 'inherit', ...options }).status ?? 1;

/** The folder to run a column from. An older Playwright gets a copy of this one with that release in it. */
function folderFor(name) {
  const { playwright } = COLUMNS[name];
  if (playwright === CURRENT) return HERE;
  const root = join(OUT, `${name}-${pass}`);
  const folder = join(root, 'tests', 'browsers');
  const modules = join(folder, 'node_modules');
  mkdirSync(folder, { recursive: true });
  for (const part of ['checks', 'lib', 'fixtures', 'package.json', 'playwright.config.mjs']) {
    rmSync(join(folder, part), { recursive: true, force: true });
    cpSync(join(HERE, part), join(folder, part), { recursive: true });
  }
  for (const link of ['node_modules', 'dist', 'tests/fixtures', 'tests/acceptance']) if (!existsSync(join(root, link))) symlinkSync(join(ROOT, link), join(root, link));
  if (!existsSync(modules) && run('npm', ['install', '--no-audit', '--no-fund', '--no-package-lock', `@playwright/test@${playwright}`], { cwd: folder, env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1' } }) !== 0) process.exit(1);
  return folder;
}

/** Where Playwright should look: the machine's own browsers if this build is there, else this folder's. */
function browsersFor({ engine, playwright }, folder) {
  const builds = JSON.parse(readFileSync(join(folder, 'node_modules/playwright-core/browsers.json'), 'utf8')).browsers;
  const { revision } = builds.find((b) => b.name === (engine === 'chromium' ? 'chromium-headless-shell' : engine));
  const build = engine === 'chromium' ? `chromium_headless_shell-${revision}` : `${engine}-${revision}`;
  const machine = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return machine && existsSync(join(machine, build)) ? machine : join(BROWSERS, `playwright-${playwright}`);
}

const environment = (name) => {
  const column = COLUMNS[name];
  const folder = folderFor(name);
  return { folder, env: { ...process.env, LC_ALL: 'C.UTF-8', CHECKS_COLUMN: name, PLAYWRIGHT_BROWSERS_PATH: browsersFor(column, folder) } };
};

if (process.argv.includes('--install')) {
  for (const name of columns) {
    const { folder, env } = environment(name);
    if (run('npx', ['playwright', 'install', '--with-deps', COLUMNS[name].engine], { cwd: folder, env }) !== 0) process.exit(1);
  }
}

if (!process.argv.includes('--report-only')) {
  if (!existsSync(join(ROOT, 'dist', 'sw.js')) || process.argv.includes('--build')) {
    if (run('npm', ['run', 'build'], { cwd: ROOT }) !== 0) process.exit(1);
  }
  process.env.CHECKS_DATA ??= join(HERE, '.data');
  await (await import('./lib/data.mjs')).writeData();
  for (const name of columns) {
    const { folder, env } = environment(name);
    for (const file of only) {
      const results = join(OUT, 'results', `${name}.${file}.${pass}.json`);
      rmSync(results, { force: true });
      console.log(`\n${COLUMNS[name].label}: ${file}`);
      run('npx', ['playwright', 'test', `checks/${file}.checks.mjs`, `--project=${COLUMNS[name].engine}`, `--repeat-each=${repeat}`], {
        cwd: folder,
        env: { ...env, CHECKS_RESULTS: results, ...(process.argv.includes('--known') && { CHECKS_KNOWN: '1' }), CHECKS_OUT: join(OUT, 'artifacts', `${name}-${pass}`) },
      });
    }
  }
}

if (!process.argv.includes('--no-report')) process.exitCode = writeReport(join(OUT, 'results')) ? 0 : 1;
