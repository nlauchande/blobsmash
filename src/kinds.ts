/**
 * The kinds of file blobsmash can combine. The person picks one kind, and
 * only files of that kind are combined: PDFs and images into a PDF, CSVs into
 * a CSV, workbooks into a workbook. The first kind is still called `pdf`, so
 * links such as blobsmash.com/#pdf keep working.
 */

export type Kind = 'pdf' | 'csv' | 'excel';

export const KINDS: Kind[] = ['pdf', 'csv', 'excel'];

/** Plural nouns for messages: "Add at least 2 CSVs". */
export const KIND_NAMES: Record<Kind, string> = { pdf: 'files', csv: 'CSVs', excel: 'Excel workbooks' };

/** The label on the button that combines `count` files of a kind. */
export function combineLabel(kind: Kind, count: number): string {
  const noun = { pdf: 'files', csv: 'CSVs', excel: 'workbooks' }[kind];
  return `Combine ${count} ${noun} & download`;
}

/** What a combined file of each kind is saved as. */
export const OUTPUT_EXTENSION: Record<Kind, string> = { pdf: 'pdf', csv: 'csv', excel: 'xlsx' };

const BY_EXTENSION: Record<string, Kind> = {
  pdf: 'pdf',
  jpg: 'pdf',
  jpeg: 'pdf',
  png: 'pdf',
  heic: 'pdf',
  heif: 'pdf',
  csv: 'csv',
  tsv: 'csv',
  xlsx: 'excel',
  xlsm: 'excel',
  xls: 'excel',
};

const BY_TYPE: Record<string, Kind> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'pdf',
  'image/png': 'pdf',
  'image/heic': 'pdf',
  'image/heif': 'pdf',
  'text/csv': 'csv',
  'text/tab-separated-values': 'csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'excel',
  'application/vnd.ms-excel.sheet.macroenabled.12': 'excel',
  'application/vnd.ms-excel': 'excel',
};

export const extensionOf = (name: string) => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

/** What a file is, going by its name and then its type; undefined if neither says. */
export function kindOf(file: { name: string; type: string }): Kind | undefined {
  return BY_EXTENSION[extensionOf(file.name)] ?? BY_TYPE[file.type.toLowerCase()];
}

/** What the file picker offers for a kind. */
export function acceptFor(kind: Kind): string {
  const pick = (map: Record<string, Kind>, prefix = '') =>
    Object.entries(map)
      .filter(([, value]) => value === kind)
      .map(([key]) => prefix + key);
  return [...pick(BY_TYPE), ...pick(BY_EXTENSION, '.')].join(',');
}
