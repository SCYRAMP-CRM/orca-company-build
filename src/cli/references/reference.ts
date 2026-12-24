import type {
  RuntimeReferenceFindResult,
  RuntimeReferenceListResult
} from '../../shared/workspace-attachments/runtime-reference-contracts'
import type { WorkspaceAttachment } from '../../shared/worktree/types'
import {
  getWorkspaceReferenceIdentifier,
  getWorkspaceReferenceIdentity,
  parseWorkspaceReferenceQuery
} from '../../shared/workspace-attachments/workspace-reference-identity'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import {
  getOptionalPositiveIntegerFlag,
  getOptionalStringFlag,
  getRepeatedStringFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { parseReferenceInputs, parseReferenceUrls, resolveReferenceInputs } from './reference-input'
import { RuntimeClientError, type RuntimeCallOptions } from '../runtime/connection/types'
import { selectTargetRequest } from '../runtime/connection/target-request-selection'
import { WORKTREE_LINKED_ITEMS_DELTA_RUNTIME_CAPABILITY } from '../../shared/workspace-attachments/workspace-attachment-capabilities'
import type { RuntimeRpcSuccess } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'

// Older hosts may advertise linked-item deltas without supporting reference.*.
async function callReference<TResult>(
  client: HandlerContext['client'],
  method: 'reference.list' | 'reference.find',
  params: unknown,
  options?: RuntimeCallOptions
): Promise<RuntimeRpcSuccess<TResult>> {
  try {
    return options
      ? await client.call<TResult>(method, params, options)
      : await client.call<TResult>(method, params)
  } catch (error) {
    if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
      throw new RuntimeClientError(
        'incompatible_runtime',
        'This Orca host does not support reference commands yet. Update Orca on the execution host.'
      )
    }
    throw error
  }
}

function workspaceTarget({ flags, client, cwd }: HandlerContext, required = true) {
  const selector = required
    ? getRequiredStringFlag(flags, 'worktree')
    : getOptionalStringFlag(flags, 'worktree')
  if (selector !== 'current' && selector !== 'active') {
    return {
      worktree: selector,
      ...(!client.isRemote && selector?.startsWith('path:') ? { cwd } : {})
    }
  }
  if (client.isRemote) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${selector} is a local cwd shortcut. Pass an explicit worktree selector on the remote host.`
    )
  }
  return { worktree: 'current', cwd }
}

function label(item: WorkspaceAttachment): string {
  return (
    item.url ??
    getWorkspaceReferenceIdentifier(item) ??
    `${item.provider}:${item.type}:${item.number}`
  )
}

function formatList(result: RuntimeReferenceListResult): string {
  return result.references.length
    ? result.references.map((item) => `${label(item)}\t${item.key}`).join('\n')
    : 'No linked references.'
}

function formatFind(result: RuntimeReferenceFindResult): string {
  const rows = result.matches.map(({ workspace, reference, agents }) => {
    const targets = agents.map(
      (agent) =>
        `  ${agent.linked ? 'linked' : 'workspace'} ${agent.liveness}${agent.terminal ? ` terminal=${agent.terminal}` : ''}${agent.mailbox ? ` mailbox=${agent.mailbox}` : ''}`
    )
    return [`${workspace.name}\t${workspace.id}\t${label(reference)}`, ...targets].join('\n')
  })
  if (result.truncated) {
    rows.push('More workspaces match. Increase --limit or narrow --repo/--worktree.')
  }
  return rows.join('\n') || 'No matching references.'
}

async function mutateReferences(context: HandlerContext, operation: 'add' | 'remove') {
  const { flags, client, json } = context
  const target = workspaceTarget(context)
  const values = getRepeatedStringFlag(flags, 'url')
  const input =
    operation === 'add'
      ? await resolveReferenceInputs(context, parseReferenceInputs(values))
      : parseReferenceUrls(values)
  const keys = operation === 'remove' ? getRepeatedStringFlag(flags, 'key') : []
  if (input.length === 0 && keys.length === 0) {
    throw new RuntimeClientError(
      'invalid_argument',
      operation === 'add'
        ? 'Pass at least one full URL or Jira issue key.'
        : 'Pass at least one full URL or --key.'
    )
  }
  const result = await updateStoredWorkspaceReferences(client, target, operation, input, keys)
  printResult(result, json, (value) =>
    value.changes
      .map(({ key, changed, reason }) => `${operation}\t${changed ? 'changed' : reason}\t${key}`)
      .join('\n')
  )
}

export function listStoredWorkspaceReferences(client: HandlerContext['client'], worktree: string) {
  return callReference<RuntimeReferenceListResult>(client, 'reference.list', { worktree })
}

export async function updateStoredWorkspaceReferences(
  client: HandlerContext['client'],
  target: { worktree?: string; cwd?: string },
  operation: 'add' | 'remove',
  input: WorkspaceAttachment[],
  keys: string[],
  signal?: AbortSignal
) {
  const before = await callReference<RuntimeReferenceListResult>(client, 'reference.list', target, {
    signal
  })
  const workspace = before.result.worktree
  const workspaceSelector = workspace.identity
    ? `identity:${workspace.identity.key}`
    : `id:${workspace.id}`
  const stored = before.result.references.map(({ key, selected: _selected, ...item }) => ({
    item,
    // Reference keys come from the host, which may run a different build.
    keys: new Set([key, getWorkspaceReferenceIdentity(item)])
  }))
  const base = stored.map(({ item }) => item)
  const isLinked = (key: string) => stored.some(({ keys }) => keys.has(key))
  const requestedKeys = new Set([...input.map(getWorkspaceReferenceIdentity), ...keys])
  const changes = [...requestedKeys].map((key) => {
    const changed = operation === 'add' ? !isLinked(key) : isLinked(key)
    return {
      key,
      operation,
      changed,
      ...(!changed ? { reason: operation === 'add' ? 'already_linked' : 'not_linked' } : {})
    }
  })
  if (changes.some((change) => change.changed)) {
    // Preserve same-URL twins with distinct source contexts when preparing the host's delta merge.
    const linkedItems =
      operation === 'add'
        ? [...base, ...input.filter((item) => !isLinked(getWorkspaceReferenceIdentity(item)))]
        : stored
            .filter(({ keys }) => ![...keys].some((key) => requestedKeys.has(key)))
            .map(({ item }) => item)
    const updates = {
      linkedItemsBase: base,
      linkedItems,
      linkedItemsSelectionChanged: false
    }
    const [method, params] =
      workspace.kind === 'folder'
        ? [
            'folderWorkspace.update',
            { folderWorkspaceId: workspace.id.slice('folder:'.length), updates }
          ]
        : ['worktree.set', { worktree: workspaceSelector, ...updates }]
    await client.call(method, params, {
      signal,
      requestSelection: selectTargetRequest(params, {
        runtimeId: before._meta.runtimeId,
        capability: WORKTREE_LINKED_ITEMS_DELTA_RUNTIME_CAPABILITY
      })
    })
  }
  const params = { worktree: workspaceSelector }
  const result = await callReference<RuntimeReferenceListResult>(client, 'reference.list', params, {
    signal,
    requestSelection: selectTargetRequest(params, { runtimeId: before._meta.runtimeId })
  })
  return { ...result, result: { ...result.result, changes } }
}

export const REFERENCE_HANDLERS: Record<string, CommandHandler> = {
  'reference list': async (context) => {
    const result = await callReference<RuntimeReferenceListResult>(
      context.client,
      'reference.list',
      workspaceTarget(context)
    )
    printResult(result, context.json, formatList)
  },
  'reference add': (context) => mutateReferences(context, 'add'),
  'reference remove': (context) => mutateReferences(context, 'remove'),
  'reference find': async (context) => {
    const query = getRequiredStringFlag(context.flags, 'query')
    try {
      parseWorkspaceReferenceQuery(query)
    } catch (error) {
      throw new RuntimeClientError(
        'invalid_argument',
        error instanceof Error ? error.message : 'Invalid reference query.'
      )
    }
    const target = workspaceTarget(context, false)
    const repo = getOptionalStringFlag(context.flags, 'repo')
    if (target.worktree && repo) {
      throw new RuntimeClientError('invalid_argument', 'Pass --worktree or --repo, not both.')
    }
    const result = await callReference<RuntimeReferenceFindResult>(
      context.client,
      'reference.find',
      {
        query,
        ...target,
        repo,
        includeArchived: context.flags.get('include-archived') === true,
        limit: getOptionalPositiveIntegerFlag(context.flags, 'limit')
      }
    )
    printResult(result, context.json, formatFind)
  }
}
