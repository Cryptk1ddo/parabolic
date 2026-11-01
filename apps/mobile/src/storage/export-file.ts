/**
 * Writes the export to the app's cache and opens the share sheet, so the person chooses where it goes.
 * Nothing is sent anywhere by Parabolic itself. Earlier export files are removed first.
 */
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';

const PREFIX = 'parabolic-export-';

export async function shareExport(name: string, data: unknown): Promise<'shared' | 'unavailable'> {
  if (!(await isAvailableAsync())) return 'unavailable';
  for (const item of Paths.cache.list()) {
    if (item instanceof File && item.name.startsWith(PREFIX)) item.delete();
  }
  const file = new File(Paths.cache, name);
  file.create();
  file.write(JSON.stringify(data, null, 2));
  await shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Export your Parabolic data', UTI: 'public.json' });
  return 'shared';
}
