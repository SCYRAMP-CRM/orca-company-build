import { expect, it, vi } from 'vitest'
import { probeComputerAddress } from './probe-computer-address'

it('says reachable when the page answers, and asks only for the page, without credentials', async () => {
  const fetchImpl = vi.fn().mockResolvedValue({ type: 'opaque' })
  expect(await probeComputerAddress('https://lap.ts.net:16788', fetchImpl)).toBe(true)
  expect(fetchImpl).toHaveBeenCalledWith(
    'https://lap.ts.net:16788/orca',
    expect.objectContaining({ mode: 'no-cors', credentials: 'omit' })
  )
})

it('says not reachable when the request fails or is stopped', async () => {
  expect(
    await probeComputerAddress(
      'https://lap.ts.net:16788',
      vi.fn().mockRejectedValue(new TypeError('x'))
    )
  ).toBe(false)
})
