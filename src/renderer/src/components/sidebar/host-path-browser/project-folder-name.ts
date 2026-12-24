import type { FilesystemPathFlavor } from '../../../../../shared/file-access/filesystem-path-flavor'
import type { DirEntry } from './remote-file-browser-entry-actions'

const WINDOWS_DEVICE =
  /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu

export function validProjectFolderName(name: string, flavor: FilesystemPathFlavor): boolean {
  if (!name || name === '.' || name === '..' || /[\\/]/.test(name) || /\p{Cc}/u.test(name)) {
    return false
  }
  return (
    flavor !== 'win32' ||
    (!/[<>:"|?*]/.test(name) && !name.endsWith('.') && !WINDOWS_DEVICE.test(name))
  )
}

export function folderNameTaken(
  entries: readonly DirEntry[],
  name: string,
  flavor: FilesystemPathFlavor
): boolean {
  const key = (value: string): string => (flavor === 'win32' ? value.toLowerCase() : value)
  const candidate = key(name)
  return entries.some((entry) => key(entry.name) === candidate)
}
