/** Getting files out of a drop, a folder picker or a file picker, and naming the ones that aren't tables. */

export interface Found {
  path: string;
  file: File;
}

/** Everything dropped, folders opened all the way down. Must be called while the drop event is being handled. */
export async function filesFromDrop(data: DataTransfer): Promise<Found[]> {
  const entries = [...data.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry());
  if (!entries.some(Boolean)) return [...data.files].map((file) => ({ path: file.name, file }));
  const out: Found[] = [];
  for (const entry of entries) if (entry) await walk(entry, '', out);
  return trimRoot(out);
}

async function walk(entry: FileSystemEntry, folder: string, out: Found[]): Promise<void> {
  const path = folder + entry.name;
  if (entry.isFile) {
    try {
      out.push({ path, file: await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)) });
    } catch {
      out.push({ path, file: new File([], entry.name) });
    }
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // A reader hands out at most 100 entries at a time.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject)).catch(() => []);
    if (!batch.length) return;
    for (const child of batch) await walk(child, `${path}/`, out);
  }
}

export const filesFromPicker = (list: FileList | null): Found[] => trimRoot([...(list ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file })));

/** When everything is inside one folder, its name is dropped from the front of every path. */
export function trimRoot<T extends { path: string }>(found: T[]): T[] {
  const root = /^[^/]+\//.exec(found[0]?.path ?? '')?.[0];
  if (!root || !found.every((f) => f.path.startsWith(root))) return found;
  return found.map((f) => ({ ...f, path: f.path.slice(root.length) }));
}

/** Files the computer keeps for itself. Not worth a line each. */
export const isSystemFile = (path: string) => /(^|\/)(\.[^/]*|~\$[^/]*|thumbs\.db|desktop\.ini|__MACOSX\/.*)$/i.test(path);

const KINDS: [RegExp, string][] = [
  [/\.xls$/i, 'An old Excel file. Save it as .xlsx to use it here.'],
  [/\.(xlsb|ods|numbers)$/i, 'A spreadsheet of a kind this page can’t open. Save it as .xlsx or CSV to use it here.'],
  [/\.pdf$/i, 'A PDF document. The detective only reads tables.'],
  [/\.(docx?|odt|rtf|pages|md)$/i, 'A written document. The detective only reads tables.'],
  [/\.(pptx?|key|odp)$/i, 'A presentation. The detective only reads tables.'],
  [/\.(jpe?g|png|gif|heic|webp|svg|tiff?|bmp)$/i, 'A picture. The detective only reads tables.'],
  [/\.(mp[34]|m4a|wav|mov|avi|mkv)$/i, 'A sound or video file.'],
  [/\.(zip|gz|7z|rar|tar)$/i, 'A compressed file. Unpack it first, then add what is inside.'],
  [/\.(eml|msg|mbox)$/i, 'An email.'],
  [/\.(sql|py|js|ts|r|sh|ipynb|html?|css|xml|ya?ml)$/i, 'Code or markup, not a table.'],
  [/\.(db|sqlite3?|mdb|accdb|dbf)$/i, 'A database file. Export its tables as CSV to use them here.'],
];

export const describeOther = (path: string) => KINDS.find(([re]) => re.test(path))?.[1] ?? 'Not a kind of file the detective knows.';
