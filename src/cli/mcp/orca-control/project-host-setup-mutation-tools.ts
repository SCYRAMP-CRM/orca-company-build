import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { posix, win32 } from 'node:path'
import { z } from 'zod'
import type { ProjectHostSetup } from '../../../shared/project/project-types'
import type { RuntimeClient } from '../../runtime/client'
import { createProjectHostSetupMutationRuntime } from './project-host-setup-mutation-runtime'
import { toolResult, write } from './result'

const text = z.string().trim().min(1).max(512)
const hostPath = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .refine(
    (value) =>
      !value.includes('\0') &&
      !/[\r\n]/.test(value) &&
      (posix.isAbsolute(value) || win32.isAbsolute(value)),
    'Use an absolute path on the selected host.'
  )
const cloneUrl = z
  .url()
  .max(4096)
  .refine((value) => {
    const url = new URL(value)
    return (
      (url.protocol === 'https:' || url.protocol === 'ssh:') &&
      !url.password &&
      (url.protocol !== 'https:' || !url.username) &&
      !url.search &&
      !url.hash
    )
  }, 'Use a credential-free HTTPS or SSH repository URL without query or fragment.')
const base = { projectId: text, hostId: text }
const selected = {
  ...base,
  setupId: text,
  expectedUpdatedAt: z
    .number()
    .int()
    .nonnegative()
    .describe('updatedAt from list_project_host_setups for the exact setup')
}
const setupChanges = z
  .strictObject({
    displayName: text.optional(),
    path: hostPath.optional(),
    worktreeBasePath: z.union([hostPath, z.literal('')]).optional(),
    kind: z.enum(['git', 'folder']).optional(),
    setupState: z.enum(['ready', 'not-set-up', 'setting-up', 'error', 'unsupported']).optional(),
    setupMethod: z
      .enum(['legacy-repo', 'imported-existing-folder', 'cloned', 'provisioned'])
      .optional()
  })
  .refine(
    (changes) => Object.values(changes).some((value) => value !== undefined),
    'Choose at least one setup field to change.'
  )

function setupSummary(setup: ProjectHostSetup) {
  return {
    id: setup.id,
    projectId: setup.projectId,
    hostId: setup.hostId,
    repoId: setup.repoId,
    path: setup.path,
    displayName: setup.displayName,
    kind: setup.kind,
    worktreeBasePath: setup.worktreeBasePath,
    setupState: setup.setupState,
    setupMethod: setup.setupMethod,
    updatedAt: setup.updatedAt
  }
}

type SetupReply = { result: { setup: ProjectHostSetup } }

export function registerProjectHostSetupMutationTools(
  server: McpServer,
  client: RuntimeClient,
  principal: 'owner' | 'bot'
): void {
  if (principal !== 'owner') {
    return
  }
  const runtime = createProjectHostSetupMutationRuntime(server, client)

  server.registerTool(
    'create_project_host_setup',
    {
      description:
        'Create a project-to-host setup record for an exact existing project and host. This does not clone or import a folder. Requires human confirmation.',
      inputSchema: z.strictObject({
        ...base,
        path: hostPath.optional(),
        kind: z.enum(['git', 'folder']).optional(),
        displayName: text.optional(),
        worktreeBasePath: hostPath.optional()
      }),
      annotations: write
    },
    (args, { signal }) =>
      toolResult(async () => {
        const runtimeId = await runtime.status(signal)
        await runtime.project(args.projectId, runtimeId, signal)
        await runtime.approve(
          `Create a setup for project ${args.projectId} on host ${args.hostId}${args.path ? ` at ${args.path}` : ''}?`,
          signal
        )
        await runtime.project(args.projectId, runtimeId, signal)
        const response = await runtime.apply<SetupReply>(
          'projectHostSetup.create',
          args,
          runtimeId,
          signal
        )
        return setupSummary(response.result.setup)
      })
  )

  server.registerTool(
    'import_project_host_folder',
    {
      description:
        'Set up an existing Git or folder directory on the exact project host. SSH-host import is unavailable on current runtimes. Requires human confirmation.',
      inputSchema: z.strictObject({
        ...base,
        path: hostPath,
        kind: z.enum(['git', 'folder']),
        displayName: text.optional()
      }),
      annotations: write
    },
    (args, { signal }) =>
      toolResult(async () => {
        const runtimeId = await runtime.status(signal)
        await runtime.project(args.projectId, runtimeId, signal)
        await runtime.approve(
          `Import ${args.kind} folder ${args.path} for project ${args.projectId} on host ${args.hostId}?`,
          signal
        )
        await runtime.project(args.projectId, runtimeId, signal)
        const response = await runtime.apply<SetupReply>(
          'projectHostSetup.setupExistingFolder',
          args,
          runtimeId,
          signal
        )
        return setupSummary(response.result.setup)
      })
  )

  server.registerTool(
    'clone_project_host_setup',
    {
      description:
        'Clone a credential-free repository URL into an absolute destination for an exact project and host. SSH-host clone is unavailable on current runtimes. Requires human confirmation.',
      inputSchema: z.strictObject({
        ...base,
        url: cloneUrl,
        destination: hostPath,
        folderName: text.optional(),
        displayName: text.optional()
      }),
      annotations: write
    },
    (args, { signal }) =>
      toolResult(async () => {
        const runtimeId = await runtime.status(signal)
        await runtime.project(args.projectId, runtimeId, signal)
        await runtime.approve(
          `Clone ${args.url} into ${args.destination} for project ${args.projectId} on host ${args.hostId}?`,
          signal
        )
        await runtime.project(args.projectId, runtimeId, signal)
        const response = await runtime.apply<SetupReply>(
          'projectHostSetup.clone',
          args,
          runtimeId,
          signal
        )
        return setupSummary(response.result.setup)
      })
  )

  server.registerTool(
    'update_project_host_setup',
    {
      description:
        'Update one selected project-host setup using its latest updatedAt value. Sensitive configuration and credentials remain in native Settings. Requires human confirmation.',
      inputSchema: z.strictObject({ ...selected, updates: setupChanges }),
      annotations: write
    },
    (args, { signal }) =>
      toolResult(async () => {
        const runtimeId = await runtime.status(signal)
        await runtime.setup(args, runtimeId, signal)
        await runtime.approve(
          `Update setup ${args.setupId} for project ${args.projectId} on host ${args.hostId}?`,
          signal
        )
        await runtime.setup(args, runtimeId, signal)
        const response = await runtime.apply<SetupReply>(
          'projectHostSetup.update',
          {
            setupId: args.setupId,
            hostId: args.hostId,
            expectedProjectId: args.projectId,
            expectedUpdatedAt: args.expectedUpdatedAt,
            updates: args.updates
          },
          runtimeId,
          signal
        )
        return setupSummary(response.result.setup)
      })
  )

  server.registerTool(
    'remove_project_host_setup',
    {
      description:
        'Remove one selected project-host setup only while its repository has no live terminals or workspace metadata. Requires human confirmation.',
      inputSchema: z.strictObject(selected),
      annotations: { ...write, destructiveHint: true }
    },
    (args, { signal }) =>
      toolResult(async () => {
        const runtimeId = await runtime.status(signal)
        await runtime.setup(args, runtimeId, signal)
        await runtime.approve(
          `Remove setup ${args.setupId} for project ${args.projectId} on host ${args.hostId}?`,
          signal
        )
        await runtime.setup(args, runtimeId, signal)
        const response = await runtime.apply<SetupReply>(
          'projectHostSetup.delete',
          {
            setupId: args.setupId,
            hostId: args.hostId,
            expectedProjectId: args.projectId,
            expectedUpdatedAt: args.expectedUpdatedAt,
            force: false
          },
          runtimeId,
          signal
        )
        return setupSummary(response.result.setup)
      })
  )
}
