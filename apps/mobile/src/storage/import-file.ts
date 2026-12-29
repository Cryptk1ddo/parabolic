/**
 * Lets the person pick an export file and reads it (PAR-165). The system picker shows every file: some providers
 * label a .json file as plain bytes, and a type filter would hide it. `parseImport` decides what the file is.
 */
import { File } from 'expo-file-system';
import { MAX_IMPORT_BYTES, TOO_LARGE } from '@/state/import';

/** The file's text, or null when nothing was picked. Throws `TOO_LARGE` before reading a file over the limit. */
export async function pickImportText(): Promise<string | null> {
  const picked = await File.pickFileAsync({});
  if (picked.canceled) return null;
  // A provider that does not say reports 0; the text is measured again when it is parsed.
  if (picked.result.size > MAX_IMPORT_BYTES) throw new Error(TOO_LARGE);
  return picked.result.text();
}
