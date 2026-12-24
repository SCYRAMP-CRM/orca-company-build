import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

const Id = lazyZodSchema(() => z.string().trim().min(1).max(256))
const RequestKey = lazyZodSchema(() => z.string().trim().min(1).max(200))
const pageFields = () => ({
  limit: z.number().int().min(1).max(200).optional(),
  cursor: z.string().max(400).optional()
})
const floorFields = () => ({ floorId: Id.optional(), projectId: Id.optional() })

const Content = lazyZodSchema(() =>
  z.object({
    instructions: z.string().max(200_000),
    context: z.string().max(200_000),
    skills: z.array(z.string().min(1).max(200)).max(200),
    memory: z.enum(['none', 'own', 'shared-floor']),
    tools: z.array(z.string().min(1).max(200)).max(200)
  })
)

const Access = lazyZodSchema(() =>
  z.object({
    subject: z.string().min(1).max(120),
    level: z.enum(['view', 'use', 'edit'])
  })
)

const Participant = lazyZodSchema(() => z.object({ kind: z.enum(['instance', 'user']), id: Id }))

const IssueFilter = lazyZodSchema(() =>
  z.object({
    creatorUserId: Id.optional(),
    creator: z.literal('me').optional(),
    instanceId: Id.optional(),
    assigneeInstanceId: Id.optional(),
    templateId: Id.optional(),
    floorId: Id.optional(),
    standalone: z.boolean().optional(),
    crmProjectId: Id.optional(),
    status: z
      .array(z.enum(['planned', 'working', 'waiting', 'needs_you', 'done', 'canceled']))
      .max(6)
      .optional(),
    query: z.string().max(200).optional()
  })
)

export const AgentsTemplatesListParams = lazyZodSchema(() =>
  z.object({
    readOnly: z.boolean().optional(),
    query: z.string().max(200).optional(),
    ...pageFields()
  })
)
export const AgentsTemplateGetParams = lazyZodSchema(() =>
  z.object({ templateId: Id, version: z.number().int().min(1).optional() })
)
export const AgentsTemplateCreateParams = lazyZodSchema(() =>
  z.object({ name: z.string().min(1).max(120), content: Content, requestKey: RequestKey })
)
export const AgentsTemplateAddVersionParams = lazyZodSchema(() =>
  z.object({
    templateId: Id,
    baseVersion: z.number().int().min(1),
    content: Content,
    note: z.string().max(500).optional(),
    requestKey: RequestKey
  })
)
export const AgentsTemplateSetAccessParams = lazyZodSchema(() =>
  z.object({ templateId: Id, access: z.array(Access).max(500), requestKey: RequestKey })
)
export const AgentsInstancesListParams = lazyZodSchema(() =>
  z.object({
    readOnly: z.boolean().optional(),
    withoutVisibleTemplate: z.boolean().optional(),
    query: z.string().max(200).optional(),
    templateId: Id.optional(),
    ownerUserId: Id.optional(),
    mine: z.boolean().optional(),
    floorId: Id.optional(),
    engine: z.string().max(60).optional(),
    ...pageFields()
  })
)
export const AgentsInstanceGetParams = lazyZodSchema(() =>
  z.object({ instanceId: Id, readOnly: z.boolean().optional() })
)
export const AgentsInstanceCreateParams = lazyZodSchema(() =>
  z.object({
    templateId: Id,
    templateVersion: z.number().int().min(1).optional(),
    name: z.string().max(80).optional(),
    engine: z.string().max(60).optional(),
    requestKey: RequestKey
  })
)
export const AgentsInstanceRenameParams = lazyZodSchema(() =>
  z.object({ instanceId: Id, name: z.string().min(1).max(80), requestKey: RequestKey })
)
export const AgentsFloorsForInstanceParams = lazyZodSchema(() =>
  z.object({
    instanceId: Id,
    query: z.string().max(200).optional(),
    includeUnlinked: z.boolean().optional(),
    ...pageFields()
  })
)
export const AgentsFloorsForFloorParams = lazyZodSchema(() =>
  z.object({ ...floorFields(), query: z.string().max(200).optional(), ...pageFields() })
)
export const AgentsFloorAssignParams = lazyZodSchema(() =>
  z.object({ instanceId: Id, ...floorFields(), requestKey: RequestKey })
)
export const AgentsFloorOpenChatParams = lazyZodSchema(() =>
  z.object({ instanceId: Id, ...floorFields() })
)
export const AgentsIssuesListParams = lazyZodSchema(() =>
  z.object({ filter: IssueFilter.optional(), ...pageFields() })
)
export const AgentsIssueGetParams = lazyZodSchema(() => z.object({ issueId: Id }))
export const AgentsIssueCreateParams = lazyZodSchema(() =>
  z.object({
    title: z.string().min(1).max(200),
    description: z.string().max(20_000).optional(),
    floorId: Id.nullable().optional(),
    projectId: Id.nullable().optional(),
    crmProjectId: Id.nullable().optional(),
    assigneeInstanceId: Id,
    originChatId: Id.optional(),
    originInstanceId: Id.optional(),
    requestKey: RequestKey
  })
)
export const AgentsIssueReassignParams = lazyZodSchema(() =>
  z.object({
    issueId: Id,
    toInstanceId: Id,
    note: z.string().max(2000).optional(),
    requestKey: RequestKey
  })
)
export const AgentsIssueParticipantParams = lazyZodSchema(() =>
  z.object({ issueId: Id, participant: Participant, requestKey: RequestKey })
)
export const AgentsSearchParams = lazyZodSchema(() =>
  z.object({
    kind: z.enum(['template', 'instance', 'all']).optional(),
    query: z.string().max(200),
    limit: z.number().int().min(1).max(200).optional()
  })
)
export const AgentsUsersBindParams = lazyZodSchema(() =>
  z.object({
    deviceId: Id,
    userId: Id,
    displayName: z.string().min(1).max(120),
    role: z.enum(['member', 'owner']).optional()
  })
)

const ChatRole = lazyZodSchema(() => z.enum(['home', 'lead', 'worker']))
export const AgentsChatSetHomePrefixParams = lazyZodSchema(() =>
  z.strictObject({ instanceId: Id, chatId: Id, prefix: z.string().max(1024) })
)

export const AgentsChatListParams = lazyZodSchema(() =>
  z.object({ instanceId: Id, ...floorFields(), role: ChatRole.optional(), ...pageFields() })
)
export const AgentsChatAddHomeParams = lazyZodSchema(() =>
  z
    .object({
      instanceId: Id,
      expectedUserId: Id,
      expectedOrganizationId: Id,
      primaryChatId: Id,
      primaryFolderId: Id,
      engine: Id,
      requestKey: RequestKey
    })
    .strict()
)
export const AgentsChatCreateParams = lazyZodSchema(() =>
  z.object({
    instanceId: Id,
    ...floorFields(),
    role: ChatRole,
    leadChatId: Id.optional(),
    name: z.string().trim().min(1).max(120).optional(),
    requestKey: RequestKey
  })
)
export const AgentsChatOpenParams = lazyZodSchema(() =>
  z.union([z.object({ chatId: Id }).strict(), z.object({ instanceId: Id }).strict()])
)
const ContextTarget = { instanceId: Id, chatId: Id }
const topicSchema = () => z.string().trim().min(1).max(90)
const revisionSchema = () => z.string().regex(/^[a-f0-9]{64}$/)
const mergeGroupFields = () => ({ instanceId: Id, floorId: Id.optional() })
const mergeFields = () => ({
  ...mergeGroupFields(),
  sourceChatIds: z.array(Id).min(1).max(1000),
  destinationChatId: Id,
  quit: z.boolean()
})
export const AgentsChatMergePreviewParams = lazyZodSchema(() => z.object(mergeFields()).strict())
export const AgentsChatMergeParams = lazyZodSchema(() =>
  z.object({ ...mergeFields(), revision: revisionSchema(), requestKey: RequestKey }).strict()
)
export const AgentsChatMergedHistoryParams = lazyZodSchema(() =>
  z.object({ ...mergeGroupFields(), ...pageFields() }).strict()
)
export const AgentsChatMergedMessagesParams = lazyZodSchema(() =>
  z
    .object({
      ...mergeGroupFields(),
      sourceChatId: Id,
      destinationChatId: Id,
      throughSessionId: Id.optional(),
      query: z.string().max(280).optional(),
      ...pageFields()
    })
    .strict()
)
export const AgentsContextOriginalsParams = lazyZodSchema(() =>
  z
    .object({
      ...ContextTarget,
      query: z.string().max(280).optional(),
      sourceChatId: Id.optional(),
      anchor: revisionSchema().optional(),
      cursor: z.string().max(140).optional(),
      limit: z.number().int().min(1).max(30).optional()
    })
    .strict()
)
export const AgentsContextListParams = lazyZodSchema(() =>
  z.object({ ...ContextTarget, query: z.string().max(280).optional() }).strict()
)
export const AgentsContextSaveParams = lazyZodSchema(() =>
  z
    .object({
      ...ContextTarget,
      topic: topicSchema(),
      text: z.string().trim().min(1).max(1200),
      expectedRevision: revisionSchema().nullable()
    })
    .strict()
)
export const AgentsContextRemoveParams = lazyZodSchema(() =>
  z.object({ ...ContextTarget, topic: topicSchema(), expectedRevision: revisionSchema() }).strict()
)
export const AgentsChatReadParams = lazyZodSchema(() =>
  z.object({
    chatId: Id,
    after: z.string().max(40).optional(),
    limit: z.number().int().min(1).max(300).optional()
  })
)
export const AgentsChatSendParams = lazyZodSchema(() =>
  z.object({ chatId: Id, text: z.string().min(1).max(20_000), requestKey: RequestKey })
)
export const AgentsUsersSetFloorGrantsParams = lazyZodSchema(() =>
  z.object({ userId: Id, floorIds: z.array(z.string().min(1).max(256)).max(5000) })
)
export const AgentsUsersUnbindParams = lazyZodSchema(() =>
  z.object({ deviceId: Id, disconnect: z.boolean().optional() })
)

const CapabilityId = lazyZodSchema(() => z.string().trim().min(1).max(64))
export const AgentsCapabilityPutParams = lazyZodSchema(() =>
  z.union([
    z.object({ kind: z.literal('skill'), id: CapabilityId, text: z.string().min(1).max(100_000) }),
    z.object({
      kind: z.literal('tool'),
      id: CapabilityId,
      name: z.string().min(1).max(64),
      url: z.string().min(1).max(2048)
    })
  ])
)
export const AgentsCapabilityGrantsParams = lazyZodSchema(() =>
  z.object({
    userId: Id,
    kind: z.enum(['skill', 'tool']),
    refs: z.array(z.string().min(1).max(64)).max(500)
  })
)
export const AgentsInstanceUpgradeParams = lazyZodSchema(() =>
  z.object({
    instanceId: Id,
    templateVersion: z.number().int().min(1).optional(),
    requestKey: RequestKey
  })
)
