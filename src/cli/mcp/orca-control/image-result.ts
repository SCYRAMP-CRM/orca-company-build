import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { RuntimeClientError } from '../../runtime/connection/types'
import { toolResult } from './result'

export async function imageToolResult(
  capture: () => Promise<{ data?: string; format: 'png' | 'jpeg' }>
): Promise<CallToolResult> {
  try {
    const { data, format } = await capture()
    if (!data) {
      throw new RuntimeClientError('screenshot_failed', 'The host returned no screenshot image.')
    }
    return { content: [{ type: 'image', data, mimeType: `image/${format}` }] }
  } catch (error) {
    return toolResult(() => Promise.reject(error))
  }
}
