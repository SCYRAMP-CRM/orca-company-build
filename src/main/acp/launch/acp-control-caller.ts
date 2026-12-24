import type { AcpStructuredChild } from '../session/children/acp-structured-child'
import type { AcpStructuredLaunch } from './acp-structured-launch-resolution'
import { withAcpSessionOpen } from './acp-instructions'

type Servers = NonNullable<AcpStructuredLaunch['mcpServers']>

export function openAcpSessionWithMcp<T>(
  launch: Pick<AcpStructuredLaunch, 'bindControlMcp' | 'mcpServers' | 'env' | 'aroundSessionOpen'>,
  child: Pick<AcpStructuredChild, 'sessionId' | 'withdrawControlCaller'> & {
    connection: Pick<AcpStructuredChild['connection'], 'kept'>
  },
  cwd: string,
  signal: AbortSignal,
  assertStarting: () => void,
  open: (servers: Servers) => Promise<T>
): Promise<T> {
  const { bindControlMcp, mcpServers = [] } = launch
  if (child.connection.kept) {
    return open(mcpServers)
  }
  return withAcpSessionOpen(launch, cwd, async () => {
    if (!bindControlMcp) {
      return open(mcpServers)
    }
    child.withdrawControlCaller?.()
    const live = new AbortController()
    const withdraw = () => live.abort()
    child.withdrawControlCaller = withdraw
    signal.addEventListener('abort', withdraw, { once: true })
    try {
      assertStarting()
      const servers = await bindControlMcp(child.sessionId, launch.env, live.signal)
      assertStarting()
      return await open(servers)
    } catch (error) {
      withdraw()
      throw error
    } finally {
      signal.removeEventListener('abort', withdraw)
    }
  })
}
