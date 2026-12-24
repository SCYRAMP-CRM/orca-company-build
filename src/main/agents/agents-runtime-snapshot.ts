import type { AgentChatInstance, AgentChatScope } from '../../shared/agents/agents-contract'
import type { AgentActor, AgentBotLite, AgentsPorts } from './agents-ports'
import type { AgentsRuntimeReader, AgentsRuntimeSnapshot } from './agents-runtime-snapshot-types'

export type { AgentsRuntimeReader, AgentsRuntimeSnapshot } from './agents-runtime-snapshot-types'

export function runtimeReader(
  data: AgentsRuntimeSnapshot,
  ports: AgentsPorts
): AgentsRuntimeReader {
  const root = (id: string) => ports.chats.rootOf?.(id) ?? id
  const actorOf = (id: string) => {
    const actor = data.actors.get(id)
    return actor ? { ...actor } : null
  }
  const actorOfDevice = (deviceId: string) => {
    const user = data.devices.get(deviceId)
    const actor = user && actorOf(user)
    return actor ? { ...actor, deviceId } : null
  }
  const bindingCurrent = (actor: AgentActor) => {
    const current = actor.deviceId ? actorOfDevice(actor.deviceId) : actorOf(actor.userId)
    return (
      current?.userId === actor.userId &&
      current.orgId === actor.orgId &&
      current.role === actor.role
    )
  }
  const mayUseFloor = (actor: AgentActor, floorId: string) => {
    const grants = data.grants.get(actor.userId)
    return actor.role === 'owner' || Boolean(grants?.has('*') || grants?.has(floorId))
  }
  const linked = (actor: AgentActor, botId: string, floorId: string) =>
    data.instances.get(botId)?.floors.has(floorId) && mayUseFloor(actor, floorId)
      ? ports.floors.get(floorId, actor)
      : null
  const owner = (botId: string) => {
    const instance = data.instances.get(botId)
    const actor = instance && actorOf(instance.ownerUserId)
    return actor?.orgId === data.organizationId ? actor : null
  }
  const home = (bot: AgentBotLite): AgentChatInstance | null =>
    bot.chatSessionId
      ? {
          instanceId: bot.id,
          role: 'home',
          main: true,
          name: 'Home',
          chatId: bot.chatSessionId,
          ordinal: 1,
          workspaceId: bot.folderWorkspaceId
            ? `folder:${bot.folderWorkspaceId}`
            : ports.chats.locationOf(bot.chatSessionId),
          persisted: true,
          createdAt: bot.createdAt
        }
      : null
  const find = (id: string, botId?: string) => {
    const chatId = root(id)
    const chat = data.chats.get(chatId)
    if (chat) {
      return !botId || chat.instanceId === botId ? chat : null
    }
    const bot = botId
      ? ports.bots.get(botId)
      : ports.bots.list().find((b) => b.chatSessionId === chatId || b.chatSessionId === id)
    return bot && (bot.chatSessionId === chatId || bot.chatSessionId === id) ? home(bot) : null
  }
  const isRetiredChat = (id: string) => data.redirects.has(root(id))
  const resolveChatScope = (
    id: string,
    botId: string,
    workspaceId?: string
  ): AgentChatScope | null => {
    const chat = find(id, botId)
    const actor = owner(botId)
    if (
      !chat ||
      !actor ||
      isRetiredChat(id) ||
      !ports.bots.get(botId) ||
      (workspaceId && chat.workspaceId !== workspaceId) ||
      (chat.floorId && !linked(actor, botId, chat.floorId))
    ) {
      return null
    }
    if (chat.leadChatId) {
      const lead = find(chat.leadChatId, botId)
      if (lead?.role !== 'lead' || lead.floorId !== chat.floorId || isRetiredChat(lead.chatId)) {
        return null
      }
    }
    return {
      instanceId: botId,
      role: chat.role,
      ...(chat.floorId ? { floorId: chat.floorId } : {}),
      ...(chat.leadChatId ? { leadChatId: chat.leadChatId } : {})
    }
  }
  const memoryScope = (chatId: string, botId: string, actor?: AgentActor) => {
    const scope = resolveChatScope(chatId, botId)
    const instance = data.instances.get(botId)
    if (
      !scope ||
      !instance?.memory ||
      (actor &&
        (actor.userId !== instance.ownerUserId ||
          actor.orgId !== data.organizationId ||
          !bindingCurrent(actor)))
    ) {
      return null
    }
    return { ...scope, ownerUserId: instance.ownerUserId, orgId: data.organizationId }
  }
  return {
    isQuickInput: (id) => data.quickIds.has(id),
    originalSources: (id, botId, actor) => {
      const target = memoryScope(id, botId, actor)
      const bot = ports.bots.get(botId)
      if (!target || !bot || target.role !== (target.floorId ? 'lead' : 'home')) {
        return []
      }
      const main = home(bot)
      const candidates = main ? [main, ...data.chats.values()] : [...data.chats.values()]
      return candidates.filter((chat) => {
        if (
          chat.instanceId !== botId ||
          chat.role !== target.role ||
          chat.floorId !== target.floorId
        ) {
          return false
        }
        const source = memoryScope(chat.chatId, botId, actor)
        return source?.role === target.role && source.floorId === target.floorId
      })
    },
    actorOf,
    actorOfDevice,
    mayUseFloor,
    resolveChatScope,
    memoryScope,
    isRetiredChat,
    deviceRole: (id) => {
      const user = data.devices.get(id)
      if (user === undefined) {
        return null
      }
      if (user === null) {
        return 'revoked'
      }
      return data.actors.get(user)?.role ?? 'member'
    },
    isDeviceTrusted: (id) => data.trusted.has(id),
    isProvisioned: () => data.provisioned,
    soleOwnerActor: () => {
      const owners = Array.from(data.actors.values()).filter((actor) => actor.role === 'owner')
      const only = owners.length === 1 ? owners[0] : undefined
      return only && only.orgId === data.organizationId ? { ...only } : null
    },
    ownerActor: () => {
      for (const actor of data.actors.values()) {
        if (actor.role === 'owner') {
          return { ...actor }
        }
      }
      return null
    },
    isSatelliteChat: (id, botId) => {
      const chat = find(id, botId)
      return Boolean(chat && !(chat.main && chat.role === 'home'))
    },
    redirectedChatId: (id) => {
      const first = root(id)
      if (!data.redirects.has(first)) {
        return id
      }
      const visited = new Set<string>()
      let current = first
      while (data.redirects.has(current)) {
        if (visited.has(current)) {
          throw new Error('Invalid chat handoff chain.')
        }
        visited.add(current)
        current = data.redirects.get(current)!
      }
      const chat = data.chats.get(first)
      return chat?.role === 'home' && !data.chats.has(current)
        ? (ports.bots.get(chat.instanceId)?.chatSessionId ?? current)
        : current
    },
    protectsChatHistory: (id) => data.protectedIds.has(root(id)) || data.sequences.has(id),
    protectedThrough: (id) => data.sequences.get(id) ?? null,
    mergedSources: (id, botId, actor) => {
      const scope = memoryScope(id, botId, actor)
      if (!scope || scope.role === 'worker') {
        return []
      }
      return (data.history.get(root(id)) ?? []).map((link) => ({ ...link }))
    },
    satellitePairs: () => data.satellitePairs.map(([id, key]) => [id, key]),
    acceptsSend: (actor, id, quick) => {
      if (actor.ownerSession || quick) {
        if (!quick || !actor.ownerSession) {
          return false
        }
        const { original, botId, floorId, workspaceId } = quick
        const chat = find(id, botId)
        const device = original.deviceId
        const current = actorOf(original.userId)
        return (
          !!device &&
          !!workspaceId &&
          original.role === 'owner' &&
          original.orgId === data.organizationId &&
          current?.role === 'owner' &&
          current.orgId === original.orgId &&
          Array.from(data.actors.values()).filter((a) => a.role === 'owner').length === 1 &&
          (!data.devices.has(device) || data.devices.get(device) === original.userId) &&
          actor.userId === original.userId &&
          actor.role === original.role &&
          actor.orgId === original.orgId &&
          actor.deviceId === device &&
          data.instances.get(botId)?.ownerUserId === original.userId &&
          chat?.chatId === id &&
          chat.persisted &&
          !chat.leadChatId &&
          chat.role === (floorId ? 'lead' : 'home') &&
          chat.floorId === floorId &&
          chat.workspaceId === workspaceId &&
          ports.chats.locationOf(id) === workspaceId &&
          !!resolveChatScope(id, botId, workspaceId) &&
          actor.ownerSession.deadline === original.ownerSession?.deadline &&
          [original.ownerSession, actor.ownerSession].every(
            (lease) =>
              lease?.operation === 'quickAsk' &&
              lease.instanceId === botId &&
              lease.deviceId === device &&
              Number.isSafeInteger(lease.deadline) &&
              Date.now() < lease.deadline &&
              lease.active instanceof Int32Array &&
              lease.active.length === 1 &&
              lease.active.buffer instanceof SharedArrayBuffer &&
              Atomics.load(lease.active, 0) === 0
          )
        )
      }
      const chat = find(id)
      if (
        !chat ||
        !bindingCurrent(actor) ||
        actor.orgId !== data.organizationId ||
        (actor.role !== 'owner' && actor.userId !== owner(chat.instanceId)?.userId) ||
        (chat.floorId && !linked(actor, chat.instanceId, chat.floorId))
      ) {
        return false
      }
      return Boolean(resolveChatScope(id, chat.instanceId))
    },
    botTreeChats: (botId) => {
      const list = new Map<string, AgentChatInstance | null>()
      const actor = owner(botId)
      const bot = ports.bots.get(botId)
      let hasRows = false
      for (const row of data.chats.values()) {
        if (row.instanceId !== botId) {
          continue
        }
        if (row.role === 'home') {
          hasRows = true
        }
        if (!row.workspaceId) {
          continue
        }
        hasRows = true
        let visible = !!actor && !!bot && row.role !== 'worker' && !data.redirects.has(row.chatId)
        const chat = { ...row }
        if (visible && chat.floorId && actor) {
          const floor = linked(actor, botId, chat.floorId)
          visible = !!floor
          if (floor) {
            chat.floorName = floor.name
            chat.name = chat.main ? floor.name : `${floor.name} · ${chat.name}`
          }
        }
        list.set(chat.chatId, visible ? chat : null)
      }
      const main = hasRows && bot && home(bot)
      return main ? new Map([[main.chatId, main], ...list]) : list
    }
  }
}
