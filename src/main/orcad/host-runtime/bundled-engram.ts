import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'

// Only the Windows release with this exact companion binary is enabled automatically.
// Explicit host configuration remains authoritative. Never search a workspace or PATH.
const EXPECTED = '3fef29f65c91ebf1adadbb869f15f9450829a5a9f776440dd6e674fdb8f9c7fe'

export async function bundledEngramPath(root: string): Promise<string | undefined> {
  const file = join(root, '..', 'engram', 'engram-3.8.0.exe')
  try {
    const info = await lstat(file)
    if (!info.isFile() || info.isSymbolicLink() || info.size !== 24142336) {
      return undefined
    }
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(file)) {
      hash.update(chunk)
    }
    return hash.digest('hex') === EXPECTED ? file : undefined
  } catch {
    // Missing, unreadable or damaged optional memory cannot prevent ordinary chats starting.
    return undefined
  }
}
