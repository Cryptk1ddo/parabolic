/**
 * Lets the person pick an export file and reads it (PAR-165). The system picker shows every file: some providers
 * label a .json file as plain bytes, and a type filter would hide it. `parseImport` decides what the file is.
 */
import { requireNativeModule } from 'expo';
import { File } from 'expo-file-system';
import { MAX_IMPORT_BYTES, TOO_LARGE, pickCancelled } from '../state/import';

/** The file's text, or null when nothing was picked. Throws `TOO_LARGE` before reading a file over the limit. */
export async function pickImportText(): Promise<string | null> {
  let file: File;
  try {
    // The call `File.pickFileAsync({})` makes, without its catch: that one answers "canceled" to any failure, so a
    // picker that never opened would look like a change of mind.
    const picked = await requireNativeModule<{ pickFileAsync(options: object): Promise<{ uri: string }> }>('FileSystem').pickFileAsync({});
    file = new File(picked.uri);
  } catch (e) {
    if (pickCancelled(e)) return null;
    throw e;
  }
  // A provider that does not say reports 0; the text is measured again when it is parsed.
  if (file.size > MAX_IMPORT_BYTES) throw new Error(TOO_LARGE);
  return file.text();
}
