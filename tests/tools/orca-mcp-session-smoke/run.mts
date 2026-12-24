import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { z } from 'zod'
import { RuntimeClient } from '../../../src/cli/runtime/client'
import { getPlatformUserDataPath, readMetadata } from '../../../src/cli/runtime/profile/metadata'
import { profileStateRoot } from '../../../src/main/bots/profile-state-root'
import type {
  AgentSessionAttachResult,
  AgentSessionMutationResult
} from '../../../src/shared/agent-session/agent-session-wire'
import {
  createStructuredAgentSessionOperationId,
  structuredAgentSessionCreateFingerprint
} from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { RuntimeStatus } from '../../../src/shared/remote-runtime/session-graph/runtime-session-contracts'
import { folderWorkspaceKey } from '../../../src/shared/workspace/identity/workspace-scope'
import type { RuntimeWorktreeRecord } from '../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import { checkContext } from './turn-evidence.mjs'
import { checkOutOfHomeBotWorker } from './bot-worker-scope.mjs'
import { createFixtureBot } from './desktop-fixture.mjs'
import { mcpStatusFor, runTurn, type Chat, type Surface } from './session.mjs'
import { readSmokeOptions } from './run-options.mjs'
import { checkAutomationWake, checkWorkerWorkflow } from './workflows.mjs'

const Checkpoint = z.object({
  profile: z.string(),
  agent: z.enum(['codex', 'claude']),
  projectId: z.string(),
  workspaceId: z.string(),
  bot: z.object({ id: z.string().min(1), name: z.string().min(1), folder: z.string().min(1) }),
  chats: z.array(
    z.object({
      surface: z.enum(['bot-home', 'workspace']),
      sessionId: z.uuid(),
      workspaceId: z.string(),
      providerSessionId: z.string().min(1)
    })
  )
})

async function main(): Promise<void> {
  const options = readSmokeOptions()
  if (!options) {
    return
  }
  const {
    profileArg,
    runDir,
    agent,
    phase,
    controlCli,
    controlCliEntry,
    desktopPort,
    freshOnly,
    priorDispatch
  } = options
  const profile = await realpath(profileArg)
  const inheritedProfile = process.env.ORCA_USER_DATA_PATH
  if (inheritedProfile) {
    const inherited = await realpath(inheritedProfile).catch(() => inheritedProfile)
    assert(relative(inherited, profile), 'Use a disposable profile separate from the calling chat')
  }
  const stateRoot = profileStateRoot({
    userData: profile,
    appData: dirname(getPlatformUserDataPath()),
    home: homedir(),
    ...(process.env.XDG_DATA_HOME ? { xdgDataHome: process.env.XDG_DATA_HOME } : {})
  })
  assert.equal(stateRoot, profile, 'Use a profile with its own bot storage')
  for (const key of Object.keys(process.env).filter((key) => key.startsWith('ORCA_'))) {
    delete process.env[key]
  }
  const { runtimeId, pid } = readMetadata(profile)
  const client = new RuntimeClient(profile, 60_000, null, null)
  async function call<T>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    return (
      await client.call<T>(method, params, {
        preflightRuntimeId: runtimeId,
        ...(timeoutMs === undefined ? {} : { timeoutMs })
      })
    ).result
  }

  const status = await call<RuntimeStatus>('status.get')
  assert.equal(status.graphStatus, 'ready', 'Start the private profile and wait for its graph')
  const checkpointPath = join(runDir, 'chats.json')
  if (phase === 'full' || phase === 'seed') {
    await mkdir(runDir)
  }
  const proofPath = join(runDir, `${phase}-${randomUUID()}.jsonl`)
  const record = (event: object) =>
    writeFile(proofPath, `${JSON.stringify(event)}\n`, { flag: 'a' })
  await record({ event: 'runtime', agent, profile, runtimeId, pid, version: status.appVersion })

  const turnContext = { call, record, agent, platform: status.hostPlatform }
  const failures: string[] = []

  async function attempt(step: string, run: () => Promise<void>): Promise<boolean> {
    try {
      await run()
      return true
    } catch (error) {
      const message = `${step}: ${error instanceof Error ? error.message : String(error)}`
      failures.push(message)
      await record({ event: 'step-failed', message })
      return false
    }
  }

  async function checkHomeFiles(folder: string): Promise<void> {
    const root = await realpath(join(profile, 'bots', folder))
    const fromProfile = relative(profile, root)
    assert(fromProfile.startsWith(`bots${sep}`), 'Bot home must be inside the disposable profile')
    for (const name of ['AGENTS.md', 'CLAUDE.md']) {
      const result = checkContext(await readFile(join(root, name), 'utf8'))
      await record({ event: 'generated-home-file', agent, name, ...result })
      assert.deepEqual(result.shellReferences, [], `${name} still teaches Orca shell commands`)
    }
  }

  async function stopChat(chat: Chat) {
    if (chat.surface === 'bot-home') {
      const slept = await call<{ stoppedSessionIds: string[] }>('agentSession.sleepWorkspace', {
        workspaceId: chat.workspaceId
      })
      assert(
        slept.stoppedSessionIds.includes(chat.sessionId),
        'Could not stop the bot home provider'
      )
    } else {
      const result = await call<{ ok: boolean }>('agentSession.close', {
        sessionId: chat.sessionId
      })
      assert(result.ok, `Could not close ${chat.surface} provider`)
    }
    const closed = await mcpStatusFor(call, chat.sessionId, agent === 'codex' ? true : undefined)
    assert(
      closed.status !== 'ok' ||
        closed.servers.every(
          ({ name, status }) => name !== 'orca-control' || status !== 'connected'
        ),
      `${chat.surface}: provider still reports an active Orca MCP connection after close`
    )
    await record({ event: 'closed', ...chat, mcpStatus: closed.status })
  }

  async function createChat(surface: Surface, workspaceId: string): Promise<Chat> {
    const sessionId = randomUUID()
    const worktree = `id:${workspaceId}`
    const result = await call<AgentSessionMutationResult<AgentSessionAttachResult>>(
      'agentSession.create',
      {
        worktree,
        agent,
        envelope: {
          sessionId,
          expectedRuntimeFence: null,
          clientOperationId: createStructuredAgentSessionOperationId(randomUUID),
          payloadFingerprint: structuredAgentSessionCreateFingerprint({
            sessionId,
            agent,
            worktree
          })
        }
      }
    )
    assert(result.ok, result.ok ? '' : JSON.stringify(result.refusal))
    assert.equal(result.value.sessionId, sessionId)
    await record({ event: 'created', agent, surface, sessionId, workspaceId })
    return { surface, sessionId, workspaceId }
  }

  try {
    if (
      phase === 'resume' ||
      phase === 'workflows' ||
      phase === 'bot-worker' ||
      phase === 'automation'
    ) {
      const checkpoint = Checkpoint.parse(JSON.parse(await readFile(checkpointPath, 'utf8')))
      assert.equal(checkpoint.profile, profile, 'Resume the same disposable profile')
      assert.equal(checkpoint.agent, agent, 'Resume with the same agent')
      assert.deepEqual(
        checkpoint.chats.map(({ surface }) => surface),
        ['bot-home', 'workspace']
      )
      await attempt('Generated bot home files', () => checkHomeFiles(checkpoint.bot.folder))
      if (phase === 'bot-worker') {
        const [botChat, ownerChat] = checkpoint.chats
        assert(botChat && ownerChat && controlCli)
        await attempt('Out-of-home scoped bot worker', () =>
          checkOutOfHomeBotWorker(
            {
              botChat,
              ownerChat,
              profile,
              controlCli,
              ...(controlCliEntry ? { controlCliEntry } : {}),
              freshOnly,
              ...(priorDispatch ? { priorDispatch } : {}),
              targets: checkpoint
            },
            turnContext
          )
        )
      } else if (phase === 'workflows' || phase === 'automation') {
        if (phase === 'workflows') {
          const coordinator = checkpoint.chats.find(({ surface }) => surface === 'workspace')
          assert(coordinator, 'The checkpoint must contain the disposable workspace chat')
          await attempt('Worker dispatch and report', () =>
            checkWorkerWorkflow(coordinator.sessionId, turnContext)
          )
        }
        await attempt('Automation wake and result', () =>
          checkAutomationWake(checkpoint, turnContext)
        )
      } else {
        for (const chat of checkpoint.chats) {
          await attempt(`${chat.surface} resumed`, () =>
            runTurn(chat, checkpoint, 'resumed', turnContext)
          )
        }
      }
    } else {
      const seed = randomUUID().slice(0, 8)
      const path = join(runDir, 'project')
      await mkdir(path)
      const { repo } = await call<{ repo: { id: string } }>('repo.add', {
        path,
        kind: 'folder',
        displayName: `MCP Smoke ${seed}`
      })
      const { worktree } = await call<{ worktree: RuntimeWorktreeRecord }>('worktree.create', {
        repo: `id:${repo.id}`,
        name: `MCP Smoke ${seed}`,
        activate: false,
        runHooks: false,
        noParent: true
      })
      const bot = await createFixtureBot(desktopPort, runtimeId, `MCP Smoke ${seed}`, agent)
      if (phase !== 'seed') {
        await attempt('Generated bot home files', () => checkHomeFiles(bot.folder))
      }
      const targets = {
        projectId: repo.id,
        workspaceId: worktree.id,
        bot: { id: bot.id, name: bot.name, folder: bot.folder }
      }
      const chats = [
        await createChat('bot-home', folderWorkspaceKey(bot.folderWorkspaceId)),
        await createChat('workspace', worktree.id)
      ]
      const stoppedChats: Chat[] = []
      for (const chat of chats) {
        const first = phase === 'seed' ? 'seed' : 'fresh'
        await attempt(`${chat.surface} ${first}`, () => runTurn(chat, targets, first, turnContext))
        if (await attempt(`${chat.surface} close`, () => stopChat(chat))) {
          stoppedChats.push(chat)
        }
      }
      if (
        stoppedChats.length === chats.length &&
        chats.every(({ providerSessionId }) => providerSessionId)
      ) {
        await writeFile(
          checkpointPath,
          JSON.stringify(
            {
              profile,
              agent,
              ...targets,
              chats
            },
            null,
            2
          ),
          { flag: 'wx' }
        )
      }
      if (phase === 'full') {
        for (const chat of stoppedChats.filter(({ providerSessionId }) => providerSessionId)) {
          await attempt(`${chat.surface} resumed`, () =>
            runTurn(chat, targets, 'resumed', turnContext)
          )
        }
      }
    }
    assert(failures.length === 0, failures.join('\n'))
    await record({ event: 'passed', phase, agent })
  } catch (error) {
    await record({
      event: 'failed',
      phase,
      agent,
      message: error instanceof Error ? error.message : String(error)
    })
    throw error
  } finally {
    console.log(proofPath)
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
