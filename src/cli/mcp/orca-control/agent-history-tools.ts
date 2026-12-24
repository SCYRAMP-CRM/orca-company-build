import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { AiVaultSearchFiltersSchema } from '../../../shared/ai-vault/search/ai-vault-search-contract'
import { SESSION_SEARCH_LIMIT_MAX } from '../../../shared/ai-vault/search/ai-vault-search-limit'
import { AiVaultSearchScopeIdentitySchema } from '../../../shared/ai-vault/search/ai-vault-search-scope'
import type {
  AiVaultSearchResponse,
  AiVaultSearchStatus
} from '../../../shared/ai-vault/search/ai-vault-search-types'
import type { RuntimeClient } from '../../runtime/client'
import { readOnly, toolResult } from './result'

const searchInput = z
  .strictObject({
    query: z.string().trim().min(1).describe('Phrase or distinctive identifier to search for'),
    scope: z.enum(['conversation', 'all']).optional(),
    freshness: z.enum(['indexed', 'wait-until-current']).optional(),
    limit: z.number().int().min(1).max(SESSION_SEARCH_LIMIT_MAX).optional(),
    cursor: z.string().min(1).optional(),
    filters: AiVaultSearchFiltersSchema.optional(),
    within: AiVaultSearchScopeIdentitySchema.optional()
  })
  .refine((args) => !args.within || !args.filters?.scopePaths?.length, {
    message: 'Choose a workspace or project identity, or explicit scope paths.'
  })

export function registerAgentHistoryTools(
  server: McpServer,
  client: RuntimeClient,
  principal: 'owner' | 'bot'
): void {
  if (principal !== 'owner') {
    return
  }

  server.registerTool(
    'agent_search_status',
    {
      description:
        'Check whether agent-session history search is enabled and current on this Orca host. The owner controls indexing in Settings.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(
        async () => (await client.call<AiVaultSearchStatus>('aiVault.searchStatus', {})).result
      )
  )

  server.registerTool(
    'search_agent_sessions',
    {
      description:
        'Search conversation text indexed on this Orca host. Use a distinctive query, narrow by agent, path, time or workspace, and inspect truncation and cursor state.',
      inputSchema: searchInput,
      annotations: readOnly
    },
    (args) =>
      toolResult(
        async () =>
          (await client.call<AiVaultSearchResponse>('aiVault.searchSessions', args)).result
      )
  )
}
