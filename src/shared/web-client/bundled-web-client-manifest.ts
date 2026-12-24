import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const WEB_CLIENT_FILES_FILENAME = '.orca-web-client-files.json'

/** Limits HTTP access when desktop and browser assets share one installed directory. */
export async function readBundledWebClientFiles(
  root: string
): Promise<ReadonlySet<string> | undefined> {
  const manifestPath = join(root, WEB_CLIENT_FILES_FILENAME)
  let files: unknown
  try {
    files = JSON.parse(await readFile(manifestPath, 'utf8'))
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined
    }
    throw error
  }
  if (
    !Array.isArray(files) ||
    !files.every(
      (file): file is string =>
        typeof file === 'string' &&
        (file === 'web-index.html' || /^(?:assets|cmaps|standard_fonts|wasm)\//.test(file)) &&
        !file.includes('\\') &&
        !file.includes('\0') &&
        file.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..') &&
        !file.endsWith('.map')
    ) ||
    !files.includes('web-index.html')
  ) {
    throw new Error('Invalid bundled web client file manifest')
  }
  return new Set(files)
}
