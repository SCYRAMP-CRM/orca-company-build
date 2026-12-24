export type SharedDecision = {
  topic: string
  text: string
  sourceChatId: string
  revision: string
}

type Target = { instanceId: string; chatId: string }
export type OriginalQuery = Target & {
  query?: string
  sourceChatId?: string
  anchor?: string
  cursor?: string
  limit?: number
}
export type OriginalMessage = {
  sourceChatId: string
  sourceName: string
  anchor: string
  createdAt: number
  role: 'user' | 'assistant'
  text: string
}
export type OriginalPage = {
  items: OriginalMessage[]
  older?: string
  newer?: string
}

export type AgentsContextRpc = {
  'agents.context.originals': [OriginalQuery, OriginalPage]
  'agents.context.list': [Target & { query?: string }, { decisions: SharedDecision[] }]
  'agents.context.save': [
    Target & { topic: string; text: string; expectedRevision: string | null },
    SharedDecision
  ]
  'agents.context.remove': [Target & { topic: string; expectedRevision: string }, { removed: true }]
}
