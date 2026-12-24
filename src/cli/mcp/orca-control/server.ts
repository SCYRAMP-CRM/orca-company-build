import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { readOrcaControlCallerFile } from '../../../shared/agent-session/lifecycle/launch/orca-control-caller-file'
import {
  ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV,
  readInjectedAgentSessionId
} from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { RuntimeClient } from '../../runtime/client'
import { tradeSessionToolToken } from '../../runtime/session-tool-caller'
import { dropForeignTerminalHandle } from '../../runtime/connection/runtime-source-fence'
import { readOrcaCliVersion } from '../../cli-version'
import { registerWorkspaceTools } from './workspace-tools'
import { registerAgentTools } from './agent-tools'
import { registerAgentHistoryTools } from './agent-history-tools'
import { registerAgentInventoryTools } from './agent-inventory-tools'
import { registerBrowserDeviceTools } from './browser-device-tools'
import { registerWorkspaceTerminalTools } from './workspace-terminal-tools'
import { registerProjectHostSetupTools } from './project-host-setup-tools'
import { registerProjectHostSetupMutationTools } from './project-host-setup-mutation-tools'
import { registerConnectorTools } from './connector-tools'
import { registerArtifactSetupTools } from './artifact-setup-tools'
import { registerAppTools } from './app-tools'
import { registerCommandBridgeTools } from './command-bridge-tools'
import { registerCommandTools } from './command-tools'
import { registerBundledSkillTools } from './bundled-skill-tools'
import { registerControlTools } from './control-tools'
import { runLookAroundMcp } from './look-around-server'
import {
  AdmittedRuntimeClient,
  admittedStdioTransport,
  expectedControlCaller,
  OrcaControlAdmission
} from './admission'

export function createOrcaControlMcp(client: RuntimeClient, principal: 'owner' | 'bot'): McpServer {
  const server = new McpServer(
    { name: 'orca-control', version: readOrcaCliVersion() ?? '0.0.0' },
    {
      instructions:
        'Use these tools for Orca workspace and agent operations. Use IDs from lists. Only send messages or start agents at the user’s request.'
    }
  )
  if (principal === 'owner') {
    registerWorkspaceTools(server, client)
    registerAgentTools(server, client)
    registerAgentInventoryTools(server, client)
    registerCommandBridgeTools(server, client)
    registerCommandTools(server, client)
  }
  registerAgentHistoryTools(server, client, principal)
  registerBrowserDeviceTools(server, client, principal)
  registerWorkspaceTerminalTools(server, client, principal)
  registerProjectHostSetupTools(server, client, principal)
  registerProjectHostSetupMutationTools(server, client, principal)
  registerConnectorTools(server, client, principal)
  registerArtifactSetupTools(server, client, principal)
  registerAppTools(server, client, principal)
  registerBundledSkillTools(server, client)
  registerControlTools(server, client, principal)
  return server
}

export async function runOrcaControlMcp(): Promise<void> {
  if (process.env[ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV] === 'look-around') {
    await runLookAroundMcp(
      readInjectedAgentSessionId(process.env),
      await readOrcaControlCallerFile(process.env)
    )
    return
  }
  if (process.env.ORCA_TERMINAL_HANDLE) {
    dropForeignTerminalHandle(process.env)
  }
  const expected = expectedControlCaller(process.env)
  const token = await readOrcaControlCallerFile(process.env)
  if (!expected || !token) {
    throw new Error('Orca Control requires a live, authorized caller grant.')
  }
  const admission = new OrcaControlAdmission(token, expected, process.env, (value) =>
    tradeSessionToolToken(new RuntimeClient(undefined, undefined, null, null), value)
  )
  await admission.check()
  const server = createOrcaControlMcp(new AdmittedRuntimeClient(admission), expected.principal)
  await server.connect(admittedStdioTransport(new StdioServerTransport(), admission))
}
