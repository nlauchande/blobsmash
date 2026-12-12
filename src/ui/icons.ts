const svg = (body: string, size = 20) =>
  `<svg viewBox="0 0 20 20" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  grip: `<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="7" cy="5" r="1.5"/><circle cx="13" cy="5" r="1.5"/><circle cx="7" cy="10" r="1.5"/><circle cx="13" cy="10" r="1.5"/><circle cx="7" cy="15" r="1.5"/><circle cx="13" cy="15" r="1.5"/></svg>`,
  up: svg('<path d="m5 12 5-5 5 5"/>'),
  down: svg('<path d="m5 8 5 5 5-5"/>'),
  chevron: svg('<path d="m6 8 4 4 4-4"/>', 14),
  remove: svg('<path d="m5.5 5.5 9 9m0-9-9 9"/>'),
  doc: svg('<path d="M5 2.75h6.5L15.5 6.5v10.75H5z"/><path d="M11.25 2.75V7h4.25"/>', 22),
  alert: svg('<path d="M10 3 2.5 16.5h15z"/><path d="M10 8.5v3.5m0 2.25v.01"/>', 22),
};
