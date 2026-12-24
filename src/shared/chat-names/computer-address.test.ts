import { describe, expect, it } from 'vitest'
import { computerOrcaUrl, normalizeComputerAddress } from './computer-address'

describe('normalizeComputerAddress', () => {
  it('keeps only the origin', () => {
    expect(normalizeComputerAddress(' https://lap.ts.net:16788/orca?x=1#y ')).toBe(
      'https://lap.ts.net:16788'
    )
    expect(normalizeComputerAddress('lap.ts.net:16788')).toBe('https://lap.ts.net:16788')
    expect(normalizeComputerAddress('http://127.0.0.1:18791')).toBe('http://127.0.0.1:18791')
  })
  it('refuses what is not a plain web address', () => {
    for (const bad of [
      '',
      '   ',
      'javascript:alert(1)',
      'ftp://x',
      'https://a:b@host',
      'wss://x'
    ]) {
      expect(normalizeComputerAddress(bad)).toBeNull()
    }
  })
  it('names the page of that computer', () => {
    expect(computerOrcaUrl('https://lap.ts.net:16788')).toBe('https://lap.ts.net:16788/orca')
  })
})
