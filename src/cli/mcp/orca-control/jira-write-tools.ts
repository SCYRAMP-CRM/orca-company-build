import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type {
  JiraCreateIssueResult,
  JiraMutationResult,
  JiraTransition
} from '../../../shared/jira/jira-types'
import { resolveJiraConnection } from '../../jira/jira-target'
import { RuntimeClientError, type RuntimeCallOptions } from '../../runtime/connection/types'
import type { AppRuntime } from './app-runtime'
import type { ControlPrincipal } from './control-caller'
import {
  connectorCall,
  connectorCaller,
  externalWrite,
  reference,
  registerConnectorTool,
  singleConnection
} from './connector-tool-runtime'

const siteId = singleConnection.describe('Exact connected site ID from list_jira_sites')
export const jiraSite = { siteId }
export const jiraIssue = { ...jiraSite, key: reference.describe('Jira issue key or browse URL') }
const label = z.string().trim().regex(/^\S+$/, 'A label cannot contain whitespace.')
const labels = z.array(label).min(1)
const fieldValues = z.record(z.string(), z.json())

async function jiraWrite<T extends JiraMutationResult | JiraCreateIssueResult>(
  client: AppRuntime,
  method: string,
  params: unknown,
  options: RuntimeCallOptions
) {
  let result: T
  try {
    const response = await connectorCall<T>(client, method, params, options)
    result = response.result
  } catch (error) {
    if (
      error instanceof RuntimeClientError &&
      [
        'runtime_timeout',
        'runtime_connection_failed',
        'runtime_disconnected',
        'runtime_unavailable'
      ].includes(error.code)
    ) {
      throw new RuntimeClientError(
        'jira_write_unverified',
        'Jira may have applied this write. Verify on the same site before repeating it.'
      )
    }
    throw error
  }
  if (!result.ok) {
    throw new RuntimeClientError('jira_write_failed', result.error)
  }
  return result
}

export function registerJiraWriteTools(
  server: McpServer,
  client: AppRuntime,
  principal: ControlPrincipal
) {
  registerConnectorTool(
    server,
    'create_jira_issue',
    'Create an authorized issue using a project and issue type ID verified on this Jira site.',
    z.strictObject({
      ...jiraSite,
      projectId: reference,
      issueTypeId: reference,
      title: reference,
      description: z.string().max(100_000).optional(),
      customFields: fieldValues
        .refine(
          (fields) =>
            ['project', 'issuetype', 'summary', 'description'].every(
              (field) => !Object.hasOwn(fields, field)
            ),
          'Pass project, type, title and description separately.'
        )
        .optional(),
      userFieldKeys: z.array(reference).optional()
    }),
    async (args) => {
      connectorCaller(client, principal)
      const target = await resolveJiraConnection(client, undefined, args.siteId)
      return {
        siteId: target.siteId,
        ...(await jiraWrite<JiraCreateIssueResult>(
          client,
          'jira.createIssue',
          args,
          target.options
        ))
      }
    },
    externalWrite
  )

  registerConnectorTool(
    server,
    'add_jira_issue_comment',
    'Post one authorized comment to the selected Jira issue.',
    z.strictObject({
      ...jiraIssue,
      body: reference.max(100_000)
    }),
    async ({ siteId, key, body }) => {
      connectorCaller(client, principal)
      const target = await resolveJiraConnection(client, key, siteId)
      return {
        siteId: target.siteId,
        key: target.key,
        ...(await jiraWrite<JiraMutationResult>(
          client,
          'jira.addIssueComment',
          {
            key: target.key,
            siteId: target.siteId,
            body
          },
          target.options
        ))
      }
    },
    externalWrite
  )

  registerConnectorTool(
    server,
    'transition_jira_issue',
    'Apply an available transition ID and any required screen fields to the selected Jira issue.',
    z.strictObject({
      ...jiraIssue,
      transitionId: reference,
      fields: fieldValues.optional()
    }),
    async ({ siteId, key, transitionId, fields }) => {
      connectorCaller(client, principal)
      const target = await resolveJiraConnection(client, key, siteId)
      const destination = { key: target.key, siteId: target.siteId }
      const { result: transitions } = await connectorCall<JiraTransition[]>(
        client,
        'jira.listTransitions',
        {
          ...destination,
          strict: true
        },
        target.options
      )
      if (transitions.filter(({ id }) => id === transitionId).length !== 1) {
        throw new RuntimeClientError(
          'jira_transition_unavailable',
          'List the current transitions for this issue and select an available ID.'
        )
      }
      return {
        ...destination,
        ...(await jiraWrite<JiraMutationResult>(
          client,
          'jira.updateIssue',
          {
            ...destination,
            updates: { transitionId, transitionFields: fields }
          },
          target.options
        ))
      }
    },
    externalWrite
  )

  const update = z.discriminatedUnion('field', [
    z.strictObject({ field: z.literal('assignee'), value: reference.nullable() }),
    z.strictObject({ field: z.literal('priority'), value: reference.nullable() }),
    z.strictObject({
      field: z.literal('labels'),
      operation: z.enum(['add', 'remove', 'replace']),
      value: labels
    })
  ])
  registerConnectorTool(
    server,
    'update_jira_issue_field',
    'Set or clear a Jira assignee or priority, or atomically add, remove or replace labels.',
    z.strictObject({
      ...jiraIssue,
      update
    }),
    async ({ siteId, key, update }) => {
      connectorCaller(client, principal)
      const target = await resolveJiraConnection(client, key, siteId)
      const destination = { key: target.key, siteId: target.siteId }
      const updates =
        update.field === 'assignee'
          ? { assigneeAccountId: update.value }
          : update.field === 'priority'
            ? { priorityId: update.value }
            : update.operation === 'replace'
              ? { labels: update.value }
              : { labelOperations: { [update.operation]: update.value } }
      return {
        ...destination,
        ...(await jiraWrite<JiraMutationResult>(
          client,
          'jira.updateIssue',
          {
            ...destination,
            updates
          },
          target.options
        ))
      }
    },
    externalWrite
  )
}
