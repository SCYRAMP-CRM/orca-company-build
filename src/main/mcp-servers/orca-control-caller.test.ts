import { statSync } from 'node:fs'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { assert, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import {
  ORCA_CONTROL_CALLER_FILE_ENV,
  readOrcaControlCallerFile
} from '../../shared/agent-session/lifecycle/launch/orca-control-caller-file'
import * as secureFiles from '../../shared/secure-storage/secure-file-exclusive-write'
import { createFakeWindowsSecurity } from '../../shared/secure-storage/windows-security-addon.test-fixture'
import {
  loadWindowsSecurity,
  resetWindowsSecurityLoadForTests,
  setWindowsSecurityForTests
} from '../../shared/secure-storage/windows-security-addon'
import { botToolRelay } from '../bots/tool-relay/bot-tool-relay'
import { sharedToolProcessCaller } from '../runtime/agent-session/environment/shared-tool-process-callers'
import { provisionOrcaControlCaller } from './orca-control-caller'
import { orcaControlWslServer } from './orca-control-server'

const canProtectFiles = process.platform !== 'win32' || !('error' in loadWindowsSecurity())

async function controlServer(principal: 'owner' | 'bot', sessionId?: string) {
  const server = await orcaControlWslServer('managed-orca', sessionId, principal)
  if (!server || !('command' in server) || !server.env) {
    throw new Error('Missing first-party fixture server')
  }
  return server
}

describe('Orca Control caller lifecycle', () => {
  it.skipIf(!canProtectFiles)('replaces only the live caller for the same session', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'orca-control-caller-'))
    const ownerLive = new AbortController()
    const botLive = new AbortController()
    const otherLive = new AbortController()
    const botId = 'new-bot'
    try {
      installFakeAppEnvironment({ getPath: () => profile })
      const sessionId = 'chat'
      const owner = await controlServer('owner', sessionId)
      const bot = await controlServer('bot', sessionId)
      const ownerClaim = { sessionId, botId: null }
      const botClaim = { sessionId, botId }
      const first = await provisionOrcaControlCaller(owner, ownerClaim, {}, ownerLive.signal)
      assert(first)
      const terminal = await controlServer('owner')
      const independent = await provisionOrcaControlCaller(
        terminal,
        { terminalHandle: 'term_other', botId: null },
        {},
        otherLive.signal
      )
      assert(independent)
      const initial = await readOrcaControlCallerFile(first.env)
      assert(initial)
      expect(sharedToolProcessCaller(initial)).toEqual({ ORCA_AGENT_SESSION_ID: sessionId })
      expect(await provisionOrcaControlCaller({ ...owner }, ownerClaim, {})).toBeNull()
      expect(
        await provisionOrcaControlCaller(owner, { ...ownerClaim, sessionId: 'wrong' }, {})
      ).toBeNull()
      expect(await provisionOrcaControlCaller(bot, botClaim, {})).toBeNull()
      const { token } = await botToolRelay.grant(botId, { bot: profile })
      const callerEnv = { ORCA_BOT_TOOLS_TOKEN: token, ORCA_PAIRING_CODE: 'wrong-runtime' }
      expect(await provisionOrcaControlCaller(owner, ownerClaim, callerEnv)).toBeNull()
      expect(
        await provisionOrcaControlCaller(bot, { ...botClaim, botId: 'wrong' }, callerEnv)
      ).toBeNull()
      const foreign = await controlServer('owner', sessionId)
      assert(foreign.env)
      foreign.env.ORCA_USER_DATA_PATH = join(profile, 'foreign')
      expect(await provisionOrcaControlCaller(foreign, ownerClaim, {})).toBeNull()
      expect(await readOrcaControlCallerFile(first.env)).toBe(initial)

      const replacement = await provisionOrcaControlCaller(bot, botClaim, callerEnv, botLive.signal)
      assert(replacement)
      const active = await readOrcaControlCallerFile(replacement.env)
      assert(active)
      expect(replacement.env[ORCA_CONTROL_CALLER_FILE_ENV]).not.toBe(
        first.env[ORCA_CONTROL_CALLER_FILE_ENV]
      )
      expect(replacement.env).not.toHaveProperty('ORCA_BOT_TOOLS_TOKEN')
      expect(replacement.env.ORCA_PAIRING_CODE).toBe('')
      expect(sharedToolProcessCaller(active)).toEqual({
        ORCA_AGENT_SESSION_ID: sessionId,
        ORCA_BOT_TOOLS_TOKEN: token
      })
      expect(sharedToolProcessCaller(initial)).toBeNull()
      await expect.poll(() => readOrcaControlCallerFile(first.env)).toBeNull()
      ownerLive.abort()
      first.withdraw()
      expect(await readOrcaControlCallerFile(replacement.env)).toBe(active)
      expect(independent.env.ORCA_TERMINAL_HANDLE).toBe('term_other')
      expect(await readOrcaControlCallerFile(independent.env)).not.toBeNull()
      botLive.abort()
      expect(sharedToolProcessCaller(active)).toBeNull()
      await expect.poll(() => readOrcaControlCallerFile(replacement.env)).toBeNull()
      expect(await provisionOrcaControlCaller(bot, botClaim, callerEnv, botLive.signal)).toBeNull()
      await botToolRelay.revoke(botId)
      expect(await provisionOrcaControlCaller(bot, botClaim, callerEnv)).toBeNull()
    } finally {
      ownerLive.abort()
      botLive.abort()
      otherLive.abort()
      await botToolRelay.revoke(botId)
      botToolRelay.close()
      await rm(profile, { recursive: true, force: true })
    }
  })

  it.skipIf(!canProtectFiles)(
    'withdraws the previous terminal grant if its replacement cannot be published',
    async () => {
      const profile = await mkdtemp(join(tmpdir(), 'orca-control-failed-'))
      const live = new AbortController()
      try {
        installFakeAppEnvironment({ getPath: () => profile })
        const terminal = await controlServer('owner')
        const claim = { terminalHandle: 'term_start', botId: null }
        const first = await provisionOrcaControlCaller(terminal, claim, {}, live.signal)
        assert(first)
        const token = await readOrcaControlCallerFile(first.env)
        assert(token)
        expect(sharedToolProcessCaller(token)).toEqual({ ORCA_TERMINAL_HANDLE: 'term_start' })
        const blocked = join(profile, 'profile-as-file')
        await writeFile(blocked, '')
        installFakeAppEnvironment({ getPath: () => blocked })
        expect(await provisionOrcaControlCaller(terminal, claim, {}, live.signal)).toBeNull()
        expect(sharedToolProcessCaller(token)).toBeNull()
        await expect.poll(() => readOrcaControlCallerFile(first.env)).toBeNull()
      } finally {
        live.abort()
        await rm(profile, { recursive: true, force: true })
      }
    }
  )

  it.skipIf(!canProtectFiles).each(['abort', 'replacement'])(
    'cleans up a completed write when launch ownership is lost to %s during publication',
    async (cause) => {
      const profile = await mkdtemp(join(tmpdir(), 'orca-control-pending-'))
      const live = new AbortController()
      const nextLive = new AbortController()
      const written = Promise.withResolvers<string>()
      const resume = Promise.withResolvers<void>()
      const write = secureFiles.writeNewOwnerOnlyFile
      const publisher = vi
        .spyOn(secureFiles, 'writeNewOwnerOnlyFile')
        .mockImplementationOnce(async (path, token, isCurrent) => {
          const published = await write(path, token, isCurrent)
          written.resolve(token)
          await resume.promise
          return published
        })
      let pending: ReturnType<typeof provisionOrcaControlCaller> | undefined
      try {
        installFakeAppEnvironment({ getPath: () => profile })
        const server = await controlServer('owner', 'pending')
        const claim = { sessionId: 'pending', botId: null }
        const dir = join(profile, 'orca-control-callers')
        pending = provisionOrcaControlCaller(server, claim, {}, live.signal)
        const token = await Promise.race([written.promise, pending.then(() => null)])
        assert(token)
        const [lostFile] = await readdir(dir)
        assert(lostFile)
        expect(sharedToolProcessCaller(token)).toEqual({ ORCA_AGENT_SESSION_ID: 'pending' })
        if (cause === 'abort') {
          live.abort()
        } else {
          const replacement = await provisionOrcaControlCaller(server, claim, {}, nextLive.signal)
          assert(replacement)
          expect(replacement.env[ORCA_CONTROL_CALLER_FILE_ENV]).not.toBe(lostFile)
        }
        expect(sharedToolProcessCaller(token)).toBeNull()
        resume.resolve()
        expect(await pending).toBeNull()
        const remaining = await readdir(dir)
        expect(remaining).toHaveLength(cause === 'abort' ? 0 : 1)
        expect(remaining).not.toContain(lostFile)
        if (cause === 'replacement') {
          const [replacementFile] = remaining
          const replacementToken = await readOrcaControlCallerFile({
            ORCA_USER_DATA_PATH: profile,
            [ORCA_CONTROL_CALLER_FILE_ENV]: replacementFile
          })
          assert(replacementToken)
          expect(sharedToolProcessCaller(replacementToken)).toEqual({
            ORCA_AGENT_SESSION_ID: 'pending'
          })
        }
      } finally {
        live.abort()
        nextLive.abort()
        resume.resolve()
        await pending
        publisher.mockRestore()
        await rm(profile, { recursive: true, force: true })
      }
    }
  )

  it.runIf(process.platform === 'win32')(
    'keeps the credential file empty through Windows ACL verification and removes it on failure',
    async () => {
      const profile = await mkdtemp(join(tmpdir(), 'orca-control-acl-'))
      const live = new AbortController()
      const security = createFakeWindowsSecurity()
      const getDacl = security.getDaclAces
      const setDacl = security.setDaclSddl
      const fileSizes: number[] = []
      security.getDaclAces = (path) => {
        if (basename(path) !== 'orca-control-callers') {
          fileSizes.push(statSync(path).size)
        }
        return getDacl(path)
      }
      security.setDaclSddl = (path, sddl) => {
        if (basename(path) === 'orca-control-callers') {
          setDacl(path, sddl)
        }
      }
      try {
        setWindowsSecurityForTests(security)
        installFakeAppEnvironment({ getPath: () => profile })
        const server = await controlServer('owner', 'verify')
        expect(
          await provisionOrcaControlCaller(
            server,
            { sessionId: 'verify', botId: null },
            {},
            live.signal
          )
        ).toBeNull()
        expect(fileSizes).toEqual([0, 0])
        expect(await readdir(join(profile, 'orca-control-callers'))).toEqual([])
      } finally {
        live.abort()
        resetWindowsSecurityLoadForTests()
        await rm(profile, { recursive: true, force: true })
      }
    }
  )
})
