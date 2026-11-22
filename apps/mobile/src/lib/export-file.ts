import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'

/**
 * Writes an exported file (CSV, F30) into the app cache directory and opens the native
 * Android share sheet so the user can save to Files, Drive, or share directly.
 */
export async function exportFile(filename: string, content: string, mimeType: string) {
  const file = new File(Paths.cache, filename)
  file.create({ overwrite: true })
  file.write(content)

  const available = await Sharing.isAvailableAsync()
  if (!available) {
    throw new Error('Sharing is not available on this device')
  }
  await Sharing.shareAsync(file.uri, {
    mimeType,
    dialogTitle: `Export ${filename}`,
    UTI: 'public.comma-separated-values-text',
  })
}
