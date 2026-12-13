export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : pluralForm}`;
}

/** Turn whatever the user typed into a safe download name ending in `.extension`. */
export function toFilename(input: string, extension: string): string {
  const cleaned = input
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '')
    .replace(/\.(pdf|csv|tsv|xlsx)$/i, '')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return `${cleaned || 'merged'}.${extension}`;
}

export const toPdfFilename = (input: string) => toFilename(input, 'pdf');
