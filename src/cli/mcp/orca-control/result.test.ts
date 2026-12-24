import { expect, it } from 'vitest'
import { RuntimeClientError } from '../../runtime/connection/types'
import { toolResult } from './result'

it('keeps replay evidence while withholding CLI recovery recipes from MCP errors', async () => {
  const result = await toolResult(async () => {
    throw new RuntimeClientError('not_found', 'Run `orca worktree list --json` to choose one.', {
      orchestrationRequestId: '12345678-1234-4234-8234-123456789abc'
    })
  })
  const text = result.content[0]
  if (text?.type !== 'text') {
    throw new Error('Expected MCP text result')
  }
  const body: unknown = JSON.parse(text.text)
  expect(body).toMatchObject({
    code: 'not_found',
    retryRequestId: '12345678-1234-4234-8234-123456789abc'
  })
  expect(text.text).not.toContain('orca worktree')
})
