import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { JiraConnectionStatus, JiraIssue } from '../../../shared/jira/jira-types'
import { isResolvedJiraIssueMatch, parseJiraIssueUrl } from '../../../shared/jira/jira-issue-url'
import { VALID_FILTERS } from '../../../shared/rpc-contract/jira/jira-params'
import { resolveJiraConnection } from '../../jira/jira-target'
import { RuntimeClientError } from '../../runtime/connection/types'
import type { AppRuntime } from './app-runtime'
import type { ControlPrincipal } from './control-caller'
import {
  connectorCall,
  connectorCaller,
  reference,
  registerConnectorTool
} from './connector-tool-runtime'

import { jiraSite as site, jiraIssue as issue, registerJiraWriteTools } from './jira-write-tools'

const limit = z.number().int().min(1).max(100).optional()

export function registerJiraTools(
  server: McpServer,
  client: AppRuntime,
  principal: ControlPrincipal
) {
  const registerRead = <T extends z.ZodObject>(
    name: string,
    description: string,
    schema: T,
    method: string
  ) =>
    registerConnectorTool(server, name, description, schema, async (args) => {
      connectorCaller(client, principal)
      const { siteId, key, ...rest } = z
        .object({
          siteId: reference,
          key: reference.optional()
        })
        .loose()
        .parse(args)
      const target = await resolveJiraConnection(client, key, siteId)
      const { result } = await connectorCall(
        client,
        method,
        {
          ...rest,
          siteId: target.siteId,
          key: target.key,
          strict: true
        },
        target.options
      )
      return { siteId: target.siteId, result }
    })

  registerConnectorTool(
    server,
    'list_jira_sites',
    'List saved Jira sites and their exact IDs.',
    z.strictObject({}),
    async () => {
      connectorCaller(client, principal)
      const { result } = await connectorCall<JiraConnectionStatus>(client, 'jira.readStatus')
      return {
        connected: result.connected,
        reconnectRequired: Boolean(result.credentialError),
        selectedSiteId: result.selectedSiteId ?? result.activeSiteId,
        sites: result.sites?.map(({ id, siteUrl, authType }) => ({ id, siteUrl, authType })) ?? []
      }
    }
  )

  registerConnectorTool(
    server,
    'get_jira_issue',
    'Read an issue on the specified Jira site. A browse URL must match the site.',
    z.strictObject(issue),
    async ({ siteId, key }) => {
      connectorCaller(client, principal)
      const target = await resolveJiraConnection(client, key, siteId)
      const { result } = await connectorCall<JiraIssue | null>(
        client,
        'jira.getIssue',
        { key: target.key, siteId: target.siteId, strict: true },
        target.options
      )
      const returned = result && parseJiraIssueUrl(result.url)
      if (
        !result ||
        !returned ||
        returned.issueKey !== target.key ||
        !isResolvedJiraIssueMatch(returned, target.site, result)
      ) {
        throw new RuntimeClientError(
          'jira_issue_unavailable',
          'Jira did not return the requested issue on the selected site.'
        )
      }
      return result
    }
  )
  registerRead(
    'list_jira_issues',
    'List a Jira issue queue on one site.',
    z.strictObject({
      ...site,
      filter: z.enum(VALID_FILTERS).optional(),
      limit
    }),
    'jira.listIssues'
  )
  registerRead(
    'search_jira_issues',
    'Search one Jira site using JQL.',
    z.strictObject({
      ...site,
      jql: reference,
      limit
    }),
    'jira.searchIssues'
  )
  registerRead(
    'list_jira_issue_comments',
    'Read the comments on an issue at the selected site.',
    z.strictObject(issue),
    'jira.issueComments'
  )
  registerRead(
    'list_jira_projects',
    'List projects on the selected Jira site.',
    z.strictObject(site),
    'jira.listProjects'
  )
  const project = { ...site, projectIdOrKey: reference }
  registerRead(
    'list_jira_issue_types',
    'List the create issue types for an exact Jira project.',
    z.strictObject(project),
    'jira.listIssueTypes'
  )
  registerRead(
    'list_jira_create_fields',
    'Read the field schema for creating a Jira issue in the given project and type.',
    z.strictObject({
      ...project,
      issueTypeId: reference
    }),
    'jira.listCreateFields'
  )
  registerRead(
    'list_jira_priorities',
    'List priority IDs on the selected Jira site.',
    z.strictObject(site),
    'jira.listPriorities'
  )
  registerRead(
    'list_jira_assignable_users',
    'List users assignable to this Jira issue.',
    z.strictObject({
      ...issue,
      query: reference.optional()
    }),
    'jira.listAssignableUsers'
  )
  registerRead(
    'list_jira_transitions',
    'List the current transitions and required fields for this Jira issue.',
    z.strictObject(issue),
    'jira.listTransitions'
  )

  registerJiraWriteTools(server, client, principal)
}
