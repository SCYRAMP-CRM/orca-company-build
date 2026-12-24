import { z } from 'zod'

// The CRM's personal notebook (entity type "user", entity id = the signed-in user). On the Build web app the
// Orca server answers these routes itself (`src/main/runtime/rpc/transports/websocket/crm-notes-relay.ts`): it
// forwards only the sign-in and the notes routes to the CRM and keeps the CRM token in an HttpOnly cookie of this
// browser. Nothing here reads, stores or logs a token; the password is sent once, never kept.

export const NOTES_API = '/sam-crm/api'
const ENTITY = 'user'

export type CrmNote = {
  id: string
  title: string
  content: string
  createdAt: string
  updatedAt: string
}

export type NotesFailureKind = 'signed-out' | 'unavailable' | 'failed'

export class NotesError extends Error {
  readonly kind: NotesFailureKind
  constructor(kind: NotesFailureKind, message: string) {
    super(message)
    this.name = 'NotesError'
    this.kind = kind
  }
}

const NoteRow = z.object({
  id: z.string().min(1),
  title: z.string().nullish(),
  content: z.string().nullish(),
  createdAt: z.string().nullish(),
  updatedAt: z.string().nullish()
})
const Me = z.object({ user: z.object({ id: z.union([z.string(), z.number()]) }) })
const NoteList = z.object({ notes: z.array(NoteRow) })
const Csrf = z.object({ csrfToken: z.string().min(1) })

function toNote(row: z.infer<typeof NoteRow>): CrmNote {
  return {
    id: row.id,
    title: row.title ?? '',
    content: row.content ?? '',
    createdAt: row.createdAt ?? '',
    updatedAt: row.updatedAt ?? row.createdAt ?? ''
  }
}

export type NotesClient = {
  /** The signed-in user's notes in the order the user dragged them. */
  load(): Promise<{ userId: string; notes: CrmNote[] }>
  create(userId: string, title: string): Promise<CrmNote>
  update(id: string, fields: { title: string; content: string }): Promise<void>
  remove(id: string): Promise<void>
  /** Saves the full list order: sort order becomes the index of each id. */
  reorder(ids: string[]): Promise<void>
  /** Signs in to the CRM through the Orca server. The token stays in an HttpOnly cookie, never in the page. */
  signIn(username: string, password: string): Promise<SignInResult>
  signOut(): Promise<void>
}

export type SignInResult = 'ok' | 'wrong' | 'limited' | 'unavailable'

export function createNotesClient(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init)
): NotesClient {
  let csrf: string | null = null

  async function token(force = false): Promise<string> {
    if (csrf && !force) {
      return csrf
    }
    const response = await fetchImpl(`${NOTES_API}/auth/csrf-token`, { cache: 'no-store' })
    failIfBad(response)
    const parsed = Csrf.safeParse(await readJson(response))
    if (!parsed.success) {
      throw new NotesError('failed', 'CRM session unavailable')
    }
    csrf = parsed.data.csrfToken
    return csrf
  }

  async function send(method: string, path: string, body?: unknown): Promise<unknown> {
    const run = async (force: boolean): Promise<Response> =>
      fetchImpl(`${NOTES_API}${path}`, {
        method,
        cache: 'no-store',
        headers: {
          'x-csrf-token': await token(force),
          ...(body === undefined ? {} : { 'content-type': 'application/json' })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      })
    let response = await run(false)
    if (response.status === 403) {
      // A rotated CSRF token is the one 403 worth retrying, once, with a fresh token.
      csrf = null
      response = await run(true)
    }
    failIfBad(response)
    return readJson(response)
  }

  async function get(path: string): Promise<unknown> {
    const response = await fetchImpl(`${NOTES_API}${path}`, { cache: 'no-store' })
    failIfBad(response)
    return readJson(response)
  }

  return {
    async signIn(username, password) {
      let response: Response
      try {
        response = await fetchImpl(`${NOTES_API}/auth/login`, {
          method: 'POST',
          cache: 'no-store',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ username, password })
        })
      } catch {
        return 'unavailable'
      }
      csrf = null
      if (response.ok) {
        return 'ok'
      }
      if (response.status === 401 || response.status === 400) {
        return 'wrong'
      }
      return response.status === 429 ? 'limited' : 'unavailable'
    },
    async signOut() {
      csrf = null
      try {
        await fetchImpl(`${NOTES_API}/auth/logout`, {
          method: 'POST',
          cache: 'no-store',
          headers: { 'content-type': 'application/json' },
          body: '{}'
        })
      } catch {
        // Closing the screen must never fail on a lost connection.
      }
    },
    async load() {
      const me = Me.safeParse(await get('/auth/me'))
      if (!me.success) {
        throw new NotesError('unavailable', 'The CRM did not answer')
      }
      const userId = String(me.data.user.id)
      const query = new URLSearchParams({ entity_type: ENTITY, entity_id: userId })
      const list = NoteList.safeParse(await get(`/org/notes?${query}`))
      if (!list.success) {
        throw new NotesError('failed', 'The notes could not be read')
      }
      return { userId, notes: list.data.notes.map(toNote) }
    },
    async create(userId, title) {
      const body = await send('POST', '/org/notes', {
        title,
        content: '',
        entity_type: ENTITY,
        entity_id: userId
      })
      const row = NoteRow.safeParse(body)
      if (!row.success) {
        throw new NotesError('failed', 'The note was not created')
      }
      return toNote(row.data)
    },
    async update(id, fields) {
      await send('PATCH', `/org/notes/${encodeURIComponent(id)}`, fields)
    },
    async remove(id) {
      await send('DELETE', `/org/notes/${encodeURIComponent(id)}`)
    },
    async reorder(ids) {
      await send('PATCH', '/org/notes/reorder', { note_ids: ids })
    }
  }
}

function failIfBad(response: Response): void {
  if (response.ok) {
    return
  }
  if (response.status === 401) {
    throw new NotesError('signed-out', 'Sign in to the CRM')
  }
  if (response.status === 404) {
    throw new NotesError('unavailable', 'Notes are not available on this server')
  }
  throw new NotesError('failed', `The CRM answered ${response.status}`)
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    // A server without the CRM front answers with a page, not data.
    throw new NotesError('unavailable', 'Notes are not available on this server')
  }
}
