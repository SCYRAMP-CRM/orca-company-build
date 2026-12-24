// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import WebGoalSync from './web-goal-sync'

const call = vi.hoisted(() => vi.fn())
vi.mock('../runtime/client/web-runtime-calls', () => ({ callRuntimeResult: call }))

afterEach(() => {
  cleanup()
  call.mockReset()
})

describe('WebGoalSync', () => {
  it('says it works after a release on a server without the methods, with no error', async () => {
    call.mockRejectedValue(
      new RuntimeRpcCallError({
        id: '1',
        ok: false,
        error: { code: 'method_not_found', message: 'Unknown method: goalSync.status' },
        _meta: { runtimeId: 'r' }
      })
    )
    render(<WebGoalSync />)

    expect(await screen.findByText(/works after the next Orca release/)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(call.mock.calls.every(([method]) => method === 'goalSync.status')).toBe(true)
  })

  it('shows the switch off, with nothing but the status read until the owner asks', async () => {
    call.mockResolvedValue({ enabled: false, connected: true, total: 3 })
    render(<WebGoalSync />)

    expect(await screen.findByText('Off. Nothing new is sent to the CRM.')).toBeTruthy()
    expect(call.mock.calls.every(([method]) => method === 'goalSync.status')).toBe(true)
  })
})
