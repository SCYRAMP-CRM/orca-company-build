import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { RuntimeClient } from '../../runtime/client'
import { createOrcaControlMcp } from './server'

async function catalog(principal: 'owner' | 'bot') {
  const server = createOrcaControlMcp(new RuntimeClient('unused', 1000, null, null), principal)
  const client = new Client({ name: 'catalog-test', version: '1.0.0' })
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  await client.connect(clientSide)
  try {
    return (await client.listTools()).tools
  } finally {
    await client.close()
    await server.close()
  }
}

describe('Orca Control MCP catalog', () => {
  it('advertises typed native tools and hides owner authority from a bot principal', async () => {
    const owner = await catalog('owner')
    const bot = await catalog('bot')
    const ownerNames = new Set(owner.map((tool) => tool.name))
    const botNames = new Set(bot.map((tool) => tool.name))
    expect(ownerNames.size).toBe(owner.length)
    expect(botNames.size).toBe(bot.length)

    for (const name of [
      'get_skill_guide',
      'list_tailscale_devices',
      'update_workspace',
      'agent_search_status',
      'list_orchestration_inbox',
      'list_installed_agents',
      'list_agent_models',
      'list_workspace_activity',
      'find_orca_commands',
      'run_orca_command',
      'open_file',
      'browser_switch_page',
      'list_linear_views',
      'search_agent_sessions',
      'browser_list_pages',
      'browser_click',
      'browser_type',
      'browser_press_key',
      'browser_wait',
      'browser_console',
      'desktop_capabilities',
      'desktop_click',
      'emulator_availability',
      'emulator_tap',
      'emulator_launch_app',
      'emulator_set_permission',
      'emulator_logcat',
      'show_project',
      'list_project_host_setups',
      'create_project_host_setup',
      'import_project_host_folder',
      'clone_project_host_setup',
      'update_project_host_setup',
      'remove_project_host_setup',
      'preview_workspace_cleanup',
      'list_workspace_references',
      'add_workspace_references',
      'list_terminals',
      'read_terminal',
      'create_terminal',
      'paste_terminal_agent_draft',
      'get_linear_issue',
      'create_jira_issue',
      'search_gmail',
      'upload_google_drive_file',
      'write_google_sheet',
      'list_artifacts',
      'share_artifact',
      'list_installed_skills',
      'share_installed_skills',
      'list_installed_plugins',
      'open_setup_settings',
      'list_bot_import_sources'
    ]) {
      expect(ownerNames.has(name)).toBe(true)
    }
    for (const name of [
      'get_skill_guide',
      'list_bot_connected_services',
      'list_items',
      'get_linear_issue',
      'create_jira_issue',
      'search_gmail',
      'post_slack_message',
      'start_google_setup',
      'request_composio_event_setup',
      'update_google_setup',
      'get_bot_import_source',
      'offer_composio_setup',
      'offer_composio_events_setup',
      'add_bot_remote_mcp_server'
    ]) {
      expect(botNames.has(name)).toBe(true)
    }
    for (const name of ['post_slack_message', 'start_google_setup', 'add_bot_remote_mcp_server']) {
      expect(ownerNames.has(name)).toBe(false)
    }
    for (const name of [
      'list_tailscale_devices',
      'update_workspace',
      'get_app_settings',
      'set_bot_model',
      'agent_search_status',
      'list_orchestration_inbox',
      'list_installed_agents',
      'list_agent_models',
      'list_workspace_activity',
      'find_orca_commands',
      'run_orca_command',
      'open_file',
      'browser_switch_page',
      'list_linear_views',
      'search_agent_sessions',
      'browser_click',
      'desktop_click',
      'browser_type',
      'browser_press_key',
      'browser_wait',
      'browser_console',
      'emulator_tap',
      'emulator_launch_app',
      'emulator_set_permission',
      'emulator_logcat',
      'preview_workspace_cleanup',
      'list_project_host_setups',
      'create_project_host_setup',
      'import_project_host_folder',
      'clone_project_host_setup',
      'update_project_host_setup',
      'remove_project_host_setup',
      'add_workspace_references',
      'read_terminal',
      'create_terminal',
      'paste_terminal_agent_draft',
      'share_artifact',
      'share_installed_skills',
      'open_setup_settings',
      'list_bot_import_sources'
    ]) {
      expect(botNames.has(name)).toBe(false)
    }
    for (const tool of [...owner, ...bot]) {
      expect(tool.description?.trim()).toBeTruthy()
      expect(tool.inputSchema.type).toBe('object')
      expect(tool.inputSchema.properties).toBeDefined()
    }
  })
})
