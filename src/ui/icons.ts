const svg = (body: string, size = 20) =>
  `<svg viewBox="0 0 20 20" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/**
 * A page with a coloured label, one per kind of file. The colour comes from
 * CSS (`currentColor`), so each kind can be tinted for light and dark themes.
 */
export const fileIcon = (label: string, size = 22) =>
  `<svg class="kind-icon" viewBox="0 0 20 20" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 2.75h6L15 6.25v11H5.5z"/><path d="M11.25 2.75V6.5H15"/><rect x="2" y="9.25" width="12.75" height="6.25" rx="1.25" fill="currentColor" stroke="none"/><text x="8.4" y="13.95" text-anchor="middle" font-size="4.6" font-weight="800" font-family="system-ui, sans-serif" fill="#fff" stroke="none">${label}</text></svg>`;

export const icons = {
  grip: `<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="7" cy="5" r="1.5"/><circle cx="13" cy="5" r="1.5"/><circle cx="7" cy="10" r="1.5"/><circle cx="13" cy="10" r="1.5"/><circle cx="7" cy="15" r="1.5"/><circle cx="13" cy="15" r="1.5"/></svg>`,
  up: svg('<path d="m5 12 5-5 5 5"/>'),
  down: svg('<path d="m5 8 5 5 5-5"/>'),
  chevron: svg('<path d="m6 8 4 4 4-4"/>', 14),
  remove: svg('<path d="m5.5 5.5 9 9m0-9-9 9"/>'),
  rotate: svg('<path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9"/><path d="M14.25 3v3.25H11"/>'),
  doc: svg('<path d="M5 2.75h6.5L15.5 6.5v10.75H5z"/><path d="M11.25 2.75V7h4.25"/>', 22),
  lock: svg('<rect x="4.5" y="9" width="11" height="8" rx="1.5"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>', 22),
  pdf: fileIcon('PDF'),
  csv: fileIcon('CSV'),
  excel: fileIcon('XLS'),
  alert: svg('<path d="M10 3 2.5 16.5h15z"/><path d="M10 8.5v3.5m0 2.25v.01"/>', 22),
};
