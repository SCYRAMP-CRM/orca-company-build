import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  LINEAR_CHILDREN_DEFAULT_DEPTH,
  LINEAR_CHILDREN_MAX_DEPTH,
  LINEAR_WRITE_BODY_CAP
} from '../../../shared/linear/agent-access'
import type { LinearConnectionStatus } from '../../../shared/linear/workspace-types'
import { McpListIssues } from '../../../shared/rpc-contract/linear/linear-issue-list-params'
import {
  LinearIssueList,
  LinearIssueRelationWrite,
  LinearIssueUpdateTask,
  LinearProjectList,
  LinearSaveIssue,
  LinearTeamLookup
} from '../../../shared/rpc-contract/linear/linear-agent-access-params'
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

const workspaceId = singleConnection.describe(
  'Exact Linear workspace ID from list_linear_workspaces'
)
const input = reference.describe('Linear issue ID, key or URL')
const issueTarget = { input, workspaceId }
const writeId = z
  .uuid()
  .optional()
  .describe('For an unconfirmed write, replay the identical request with its returned write ID')
const body = z
  .string()
  .max(LINEAR_WRITE_BODY_CAP)
  .refine((value) => value.trim().length > 0)
const listLimit = z.number().int().positive().optional()

export function registerLinearTools(
  server: McpServer,
  client: AppRuntime,
  principal: ControlPrincipal
) {
  const register = <T extends z.ZodObject>(
    name: string,
    description: string,
    schema: T,
    method: string,
    options?: { change?: boolean; comment?: boolean }
  ) =>
    registerConnectorTool(
      server,
      name,
      description,
      schema,
      async (args) => {
        const caller = connectorCaller(client, principal)
        const params = options?.comment ? { ...args, ...caller } : args
        return (
          await connectorCall(client, method, params, {
            timeoutMs: options?.change ? 75_000 : undefined
          })
        ).result
      },
      options?.change ? externalWrite : undefined
    )

  registerConnectorTool(
    server,
    'list_linear_workspaces',
    'List connected Linear workspace IDs and names.',
    z.strictObject({}),
    async () => {
      connectorCaller(client, principal)
      const { result } = await connectorCall<LinearConnectionStatus>(client, 'linear.status')
      return {
        connected: result.connected,
        reconnectRequired: Boolean(result.credentialError),
        selectedWorkspaceId: result.selectedWorkspaceId ?? result.activeWorkspaceId,
        workspaces:
          result.workspaces?.map(({ id, organizationName, organizationUrlKey }) => ({
            id,
            name: organizationName,
            urlKey: organizationUrlKey
          })) ?? []
      }
    }
  )

  registerConnectorTool(
    server,
    'get_linear_issue',
    'Read a Linear issue and requested context. Inline media can include expiring signed URLs.',
    z
      .strictObject({
        input,
        workspaceId: workspaceId.optional(),
        include: z
          .strictObject({
            comments: z.boolean().optional(),
            children: z.boolean().optional(),
            attachments: z.boolean().optional(),
            relations: z.boolean().optional(),
            activity: z.boolean().optional()
          })
          .optional(),
        depth: z.number().int().min(0).max(LINEAR_CHILDREN_MAX_DEPTH).optional()
      })
      .refine((args) => args.depth === undefined || args.include?.children === true, {
        message: 'Set include.children to use depth.'
      }),
    async ({ input, workspaceId, include, depth }) => {
      connectorCaller(client, principal)
      return (
        await connectorCall(
          client,
          'linear.issueContext',
          {
            input,
            workspaceId,
            include: {
              comments: false,
              children: false,
              attachments: false,
              relations: false,
              activity: false,
              ...include
            },
            depth: include?.children ? (depth ?? LINEAR_CHILDREN_DEFAULT_DEPTH) : 0
          },
          { timeoutMs: 120_000 }
        )
      ).result
    }
  )
  register(
    'search_linear_issues',
    'Search Linear issues by text in one workspace or explicitly across all.',
    z.strictObject({
      query: reference,
      workspaceId: reference.optional(),
      limit: listLimit
    }),
    'linear.agentSearchIssues'
  )
  register(
    'list_linear_issues',
    'List a Linear issue queue by team or relationship to the authorized account.',
    LinearIssueList.strict(),
    'linear.agentIssueList'
  )
  register(
    'query_linear_issues',
    'Query Linear issues with provider filters and a cursor from the same workspace and query.',
    McpListIssues,
    'linear.mcpListIssues'
  )
  register(
    'list_linear_teams',
    'List Linear teams. Use workspaceId all to include all connected workspaces.',
    z.strictObject({ workspaceId: reference.optional() }),
    'linear.agentTeamList'
  )
  const team = LinearTeamLookup.extend({ teamInput: reference, workspaceId }).strict()
  register(
    'list_linear_team_members',
    'List members of the specified Linear team.',
    team,
    'linear.agentTeamMembers'
  )
  register(
    'list_linear_team_states',
    'List workflow states and their types for the specified Linear team.',
    team,
    'linear.agentTeamStates'
  )
  register(
    'list_linear_team_labels',
    'List label IDs and names available to the specified Linear team.',
    team,
    'linear.agentTeamLabels'
  )
  register(
    'list_linear_projects',
    'List Linear projects, optionally filtered by query and workspace.',
    LinearProjectList.strict(),
    'linear.agentProjectList'
  )
  register(
    'set_linear_issue_state',
    'Set the exact supported workflow state of a Linear issue.',
    z.strictObject({
      ...issueTarget,
      to: reference.describe('State ID or exact name')
    }),
    'linear.issueSetState',
    { change: true }
  )
  register(
    'update_linear_issue_task',
    'Set or clear a Linear assignee, priority, estimate or due date, or add, remove or replace labels.',
    LinearIssueUpdateTask.omit({
      current: true,
      context: true
    })
      .extend(issueTarget)
      .strict(),
    'linear.issueUpdateTask',
    { change: true }
  )
  register(
    'save_linear_issue',
    'Create a Linear issue or edit its fields. Omit input and specify team for creation. Labels replace the entire set.',
    LinearSaveIssue.omit({
      current: true,
      context: true
    })
      .extend({
        input: input.optional(),
        workspaceId,
        writeId
      })
      .strict(),
    'linear.saveIssue',
    { change: true }
  )
  register(
    'change_linear_issue_relation',
    'Add or remove a relation to an issue in the same Linear workspace.',
    LinearIssueRelationWrite.omit({
      current: true,
      context: true
    })
      .extend(issueTarget)
      .strict(),
    'linear.issueRelationWrite',
    { change: true }
  )
  register(
    'add_linear_issue_comment',
    'Post an authorized Linear comment. Use reply_as_bot for the issue that woke the bot.',
    z.strictObject({
      ...issueTarget,
      body,
      replyTo: z.uuid().optional(),
      writeId
    }),
    'linear.issueAddComment',
    { change: true, comment: true }
  )
  register(
    'edit_linear_issue_comment',
    'Replace the full body of a Linear comment by its UUID.',
    z.strictObject({
      workspaceId,
      commentId: z.uuid(),
      body
    }),
    'linear.commentEdit',
    { change: true }
  )
  registerConnectorTool(
    server,
    'delete_linear_issue_comment',
    'Delete an explicitly selected Linear comment by UUID.',
    z.strictObject({
      workspaceId,
      commentId: z.uuid()
    }),
    async (args) => {
      connectorCaller(client, principal)
      return (await connectorCall(client, 'linear.commentDelete', args, { timeoutMs: 75_000 }))
        .result
    },
    { ...externalWrite, destructiveHint: true }
  )
  register(
    'attach_linear_issue_link',
    'Attach an authorized HTTP(S) link to a Linear issue.',
    z.strictObject({
      ...issueTarget,
      url: z.url({ protocol: /^https?$/ }),
      title: reference.optional(),
      writeId
    }),
    'linear.issueAttachLink',
    { change: true }
  )
}
