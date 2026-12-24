import { writeFixture } from './chat-names-write.test-fixture'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readComputerAddresses, writeComputerAddress } from './computer-addresses-file'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orca-addresses-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('computer addresses', () => {
  it('saves, changes and forgets one computer without touching the others', async () => {
    expect(await readComputerAddresses(dir)).toEqual({})
    expect(await writeComputerAddress(writeFixture, dir, 'lap', 'lap.ts.net:16788/orca')).toBe(true)
    expect(await writeComputerAddress(writeFixture, dir, 'pc', 'https://pc.ts.net:16787')).toBe(
      true
    )
    expect(await readComputerAddresses(dir)).toEqual({
      lap: 'https://lap.ts.net:16788',
      pc: 'https://pc.ts.net:16787'
    })
    expect(await writeComputerAddress(writeFixture, dir, 'lap', null)).toBe(true)
    expect(await readComputerAddresses(dir)).toEqual({ pc: 'https://pc.ts.net:16787' })
  })
  it('refuses a bad address and keeps what was saved', async () => {
    await writeComputerAddress(writeFixture, dir, 'lap', 'https://lap.ts.net:16788')
    expect(await writeComputerAddress(writeFixture, dir, 'lap', 'javascript:alert(1)')).toBe(false)
    expect(await readComputerAddresses(dir)).toEqual({ lap: 'https://lap.ts.net:16788' })
  })
  it('ignores a damaged or edited file', async () => {
    writeFileSync(join(dir, 'orca-chat-names-addresses.json'), '{"lap":"ftp://x","pc":5}')
    expect(await readComputerAddresses(dir)).toEqual({})
    writeFileSync(join(dir, 'orca-chat-names-addresses.json'), 'not json')
    expect(await readComputerAddresses(dir)).toEqual({})
  })
  it('holds addresses only: no names, no code', async () => {
    await writeComputerAddress(writeFixture, dir, 'lap', 'https://lap.ts.net:16788')
    expect(readFileSync(join(dir, 'orca-chat-names-addresses.json'), 'utf8')).not.toMatch(/code/i)
  })
})
