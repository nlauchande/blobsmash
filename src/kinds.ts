/** The kinds of file blobsmash can combine, and which can be combined together. */

export type Kind = 'pdf' | 'csv' | 'excel';

/** PDFs combine with PDFs; CSVs and workbooks combine with each other. */
export type Family = 'pdf' | 'table';

export const familyOf = (kind: Kind): Family => (kind === 'pdf' ? 'pdf' : 'table');

const BY_EXTENSION: Record<string, Kind> = {
  pdf: 'pdf',
  csv: 'csv',
  tsv: 'csv',
  xlsx: 'excel',
  xlsm: 'excel',
  xls: 'excel',
};

const BY_TYPE: Record<string, Kind> = {
  'application/pdf': 'pdf',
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

/** For a file whose name doesn't say: a zip or OLE container is most likely a workbook. */
export function sniffKind(head: Uint8Array): Kind {
  const zip = head[0] === 0x50 && head[1] === 0x4b;
  const ole = head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0;
  return zip || ole ? 'excel' : 'pdf';
}

/** Accepted by the file picker. */
export const ACCEPT = [
  ...Object.keys(BY_TYPE),
  ...Object.keys(BY_EXTENSION).map((extension) => `.${extension}`),
].join(',');
