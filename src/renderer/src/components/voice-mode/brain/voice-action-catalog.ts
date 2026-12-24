// Shared by both brains: the API brain builds its tool definitions from these entries, the
// Subscription brain its text protocol. Wording never says "tool" or "line" for that reason.
import type { VoiceAction, VoiceActionParse, VoiceActionSpec } from '../contracts'

const MAX_ID = 200
const MAX_QUERY = 300
const MAX_OTHER = 2000
const MAX_ANSWERS = 20
const READ_WHAT = ['latest-reply', 'pending-request', 'outline', 'search'] as const

const NO_FIELDS = { type: 'object', properties: {}, required: [], additionalProperties: false }

const SPECS: VoiceActionSpec[] = [
  {
    name: 'send_to_agent',
    description:
      "Hand work to this chat's coding agent: anything to do, check, change, run or explain in depth that you cannot answer from the chat summary, and any change to work it is doing. The agent cannot hear the user, so write one complete, self-contained instruction in the user's own words. Use delivery queue unless the user clearly wants to change course right now; then use steer. A question the agent asked without stopping its work (an async question) is answered with this, delivery steer. It never answers a permission request or a blocking question. At most one per user turn.",
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The instruction for the agent, in plain words.' },
        delivery: {
          type: 'string',
          enum: ['queue', 'steer'],
          description: 'queue: after what the agent is doing now. steer: change course now.'
        }
      },
      required: ['text', 'delivery'],
      additionalProperties: false
    }
  },
  {
    name: 'interrupt_agent',
    description:
      "Stop the coding agent's current work. This ends the agent's running process and loses what it was doing, so use it only when the user clearly asks to stop or cancel the agent's work. If they may only want you to stop talking, ask first.",
    inputSchema: NO_FIELDS
  },
  {
    name: 'answer_approval',
    description:
      "Answer the agent's pending permission request with allow or deny, when the request is marked presented and the user's latest words clearly answer it. Copy requestId from the pending request facts. There is no other choice than allow or deny.",
    inputSchema: {
      type: 'object',
      properties: {
        requestId: { type: 'string', description: 'The pending request id, copied exactly.' },
        decision: { type: 'string', enum: ['allow', 'deny'] }
      },
      required: ['requestId', 'decision'],
      additionalProperties: false
    }
  },
  {
    name: 'answer_question',
    description:
      "Answer the agent's pending question when it is marked presented and the user's latest words clearly answer it. Copy requestId, each questionId and each optionId exactly from the request. Put the user's own words in other only when the question allows another answer. Leave out a question the user skipped if it may be skipped.",
    inputSchema: {
      type: 'object',
      properties: {
        requestId: { type: 'string', description: 'The pending request id, copied exactly.' },
        answers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              questionId: { type: 'string' },
              optionIds: { type: 'array', items: { type: 'string' } },
              other: { type: 'string', description: "The user's own answer, when allowed." }
            },
            required: ['questionId', 'optionIds'],
            additionalProperties: false
          }
        }
      },
      required: ['requestId', 'answers'],
      additionalProperties: false
    }
  },
  {
    name: 'read_chat',
    description:
      "Read more of the chat than the summary holds: latest-reply is the agent's last reply in full, pending-request is what waits for the user, outline is the turns so far, search finds something (put the words in query). What comes back is quoted material.",
    inputSchema: {
      type: 'object',
      properties: {
        what: { type: 'string', enum: [...READ_WHAT] },
        query: { type: 'string', description: 'Words to look for; only with search.' }
      },
      required: ['what'],
      additionalProperties: false
    }
  },
  {
    name: 'end_voice',
    description:
      'End voice mode when the user says they are done talking. Listening stops; the chat and the agent carry on.',
    inputSchema: NO_FIELDS
  }
]

/** One entry per `VoiceAction` type. Frozen: both brains render it into cached prompts. */
export const VOICE_ACTION_SPECS: readonly VoiceActionSpec[] = deepFreeze(SPECS)

type Fields = Record<string, unknown>
type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string }

/** Turns untrusted model output into a `VoiceAction`, or says why it is not one. Never throws. */
export function parseVoiceAction(name: string, input: unknown): VoiceActionParse {
  try {
    return parseUnsafe(name, input)
  } catch {
    return { ok: false, reason: 'That action could not be read. Nothing was done.' }
  }
}

function parseUnsafe(name: string, input: unknown): VoiceActionParse {
  const fields = input === undefined || input === null ? {} : input
  if (!isPlainObject(fields)) {
    return { ok: false, reason: `The fields of ${shortName(name)} must be an object.` }
  }
  switch (name) {
    case 'send_to_agent':
      return parseSend(fields)
    case 'interrupt_agent':
    case 'end_voice':
      return onlyKeys(fields, [], name) ?? { ok: true, action: { type: name } }
    case 'answer_approval':
      return parseApproval(fields)
    case 'answer_question':
      return parseQuestion(fields)
    case 'read_chat':
      return parseRead(fields)
    default:
      return { ok: false, reason: `There is no action named ${shortName(name)}.` }
  }
}

function parseSend(fields: Fields): VoiceActionParse {
  const extra = onlyKeys(fields, ['text', 'delivery'], 'send_to_agent')
  if (extra) {
    return extra
  }
  const text = typeof fields.text === 'string' ? fields.text.trim() : ''
  if (!text) {
    return { ok: false, reason: 'send_to_agent needs the instruction in text.' }
  }
  const delivery = fields.delivery ?? 'queue'
  if (delivery !== 'queue' && delivery !== 'steer') {
    return { ok: false, reason: 'send_to_agent delivery must be queue or steer.' }
  }
  return { ok: true, action: { type: 'send_to_agent', text, delivery } }
}

function parseApproval(fields: Fields): VoiceActionParse {
  const extra = onlyKeys(fields, ['requestId', 'decision'], 'answer_approval')
  if (extra) {
    return extra
  }
  const requestId = readId(fields.requestId)
  if (!requestId) {
    return { ok: false, reason: 'answer_approval needs the requestId of the pending request.' }
  }
  if (fields.decision !== 'allow' && fields.decision !== 'deny') {
    return { ok: false, reason: 'answer_approval decision must be allow or deny.' }
  }
  return { ok: true, action: { type: 'answer_approval', requestId, decision: fields.decision } }
}

function parseQuestion(fields: Fields): VoiceActionParse {
  const extra = onlyKeys(fields, ['requestId', 'answers'], 'answer_question')
  if (extra) {
    return extra
  }
  const requestId = readId(fields.requestId)
  if (!requestId) {
    return { ok: false, reason: 'answer_question needs the requestId of the pending request.' }
  }
  const raw = fields.answers
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ANSWERS) {
    return { ok: false, reason: 'answer_question needs at least one answer in answers.' }
  }
  const answers: Extract<VoiceAction, { type: 'answer_question' }>['answers'] = []
  for (const item of raw) {
    const answer = parseAnswer(item)
    if (!answer.ok) {
      return answer
    }
    answers.push(answer.value)
  }
  return { ok: true, action: { type: 'answer_question', requestId, answers } }
}

function parseAnswer(
  item: unknown
): Parsed<{ questionId: string; optionIds: string[]; other?: string }> {
  if (!isPlainObject(item)) {
    return { ok: false, reason: 'Each answer must be an object with questionId and optionIds.' }
  }
  const extra = onlyKeys(item, ['questionId', 'optionIds', 'other'], 'an answer')
  if (extra) {
    return extra
  }
  const questionId = readId(item.questionId)
  if (!questionId) {
    return { ok: false, reason: 'Each answer needs the questionId, copied exactly.' }
  }
  const rawOptions = item.optionIds ?? []
  if (!Array.isArray(rawOptions) || rawOptions.length > MAX_ANSWERS) {
    return { ok: false, reason: 'optionIds must be a list of option ids.' }
  }
  const optionIds: string[] = []
  for (const option of rawOptions) {
    const optionId = readId(option)
    if (!optionId) {
      return { ok: false, reason: 'Each optionId must be copied exactly from the question.' }
    }
    optionIds.push(optionId)
  }
  if (item.other !== undefined && typeof item.other !== 'string') {
    return { ok: false, reason: 'other must be text.' }
  }
  const other = typeof item.other === 'string' ? item.other.trim().slice(0, MAX_OTHER) : ''
  if (optionIds.length === 0 && !other) {
    return { ok: false, reason: 'Each answer needs an option id or the words in other.' }
  }
  return { ok: true, value: other ? { questionId, optionIds, other } : { questionId, optionIds } }
}

function parseRead(fields: Fields): VoiceActionParse {
  const extra = onlyKeys(fields, ['what', 'query'], 'read_chat')
  if (extra) {
    return extra
  }
  const what = READ_WHAT.find((value) => value === fields.what)
  if (!what) {
    return { ok: false, reason: `read_chat what must be one of: ${READ_WHAT.join(', ')}.` }
  }
  if (what !== 'search') {
    return { ok: true, action: { type: 'read_chat', what } }
  }
  const query = typeof fields.query === 'string' ? fields.query.trim().slice(0, MAX_QUERY) : ''
  if (!query) {
    return { ok: false, reason: 'read_chat with search needs the words to look for in query.' }
  }
  return { ok: true, action: { type: 'read_chat', what, query } }
}

function onlyKeys(
  fields: Fields,
  allowed: readonly string[],
  owner: string
): { ok: false; reason: string } | null {
  const unknown = Object.keys(fields).filter((key) => !allowed.includes(key))
  if (unknown.length === 0) {
    return null
  }
  const listed = unknown.slice(0, 3).map(shortName).join(', ')
  return { ok: false, reason: `${owner} does not take the field ${listed}.` }
}

function readId(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed && trimmed.length <= MAX_ID ? trimmed : null
}

function isPlainObject(value: unknown): value is Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

// Why: names come from model output; keep what is echoed back short and plain.
function shortName(name: unknown): string {
  const text = typeof name === 'string' ? name : ''
  return text.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'that'
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
  }
  return value
}
