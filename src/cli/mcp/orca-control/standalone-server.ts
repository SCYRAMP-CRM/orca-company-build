// The entry of the packaged MCP server, built into `out/mcp/orca-control-server.js`.
import { runOrcaControlMcp } from './server'

void runOrcaControlMcp().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
