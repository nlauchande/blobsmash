/**
 * Breaks found and traced: expected failures, one entry each. The check goes red when the break
 * stops happening (take the entry out) or when it fails with some other error.
 *
 * `columns` are names from lib/columns.mjs. `error` must match the check's failure. `trouble`
 * matches page errors that this break causes in other checks, which would otherwise fail too.
 */
export const KNOWN = [
  {
    id: 'pdf-previews-need-newest-browsers',
    title: 'Combine shows no PDF previews in browsers older than Safari 26.2, Firefox 144 or Chrome 145',
    kind: 'app',
    checks: ['combine/pdf-previews', 'combine/encrypted-previews', 'combine/offline-previews'],
    columns: ['firefox-128', 'webkit-18'],
    error: /\.file__thumb canvas/,
    trouble: /Can't find variable: Iterator|Iterator is not defined|getOrInsertComputed|GlobalWorkerOptions/,
  },
  {
    id: 'show-query-box-after-reload',
    title: 'Filter: after a reload in Firefox, "Show query" is ticked but the query is hidden',
    kind: 'app',
    checks: ['filter/reload-controls'],
    columns: ['firefox', 'firefox-128'],
    error: /"Show query" is ticked but the box isn't/,
  },
];
