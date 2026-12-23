/** The report's columns: a browser engine, and the Playwright release whose build of it is used. */
export const CURRENT = '1.63.0';
export const COLUMNS = {
  chromium: { engine: 'chromium', playwright: CURRENT, label: 'Chromium (control)' },
  firefox: { engine: 'firefox', playwright: CURRENT, label: 'Firefox' },
  webkit: { engine: 'webkit', playwright: CURRENT, label: 'WebKit' },
  // People don't all have this month's browser. Playwright 1.46.1 (August 2024) still runs here.
  'firefox-128': { engine: 'firefox', playwright: '1.46.1', label: 'Firefox, older' },
  'webkit-18': {
    engine: 'webkit',
    playwright: '1.46.1',
    label: 'WebKit, older',
    // This Linux build leaves out an interface that DuckDB names in an `instanceof`; Safari has had it since 15.2.
    standIn: 'FileSystemSyncAccessHandle',
  },
};
