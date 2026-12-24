import Database from '../sqlite/sync-database'
import type {
  AgentJournalRenderItem,
  AgentJournalMessageItem
} from '../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../shared/agent-session/journal/agent-session-journal-item-key'
import { migrateJournalDomainSchema } from '../native-chat/agent-session-journal/journal-domain-schema'
import { writeJournalDomainCurrentItem } from '../native-chat/agent-session-journal/journal-domain-current-item'
import { runJournalTransaction } from '../native-chat/agent-session-journal/database/journal-database'
import { journalSqlReads } from '../native-chat/agent-session-journal/journal-sql-reads'
import { readJournalSqlPoint } from '../native-chat/agent-session-journal/journal-sql-point-read'

export function fixtureJournal(path: string) {
  const db = new Database(path)
  migrateJournalDomainSchema(db)
  const reads = (sessionId: string) =>
    journalSqlReads({ point: async (request) => readJournalSqlPoint(db, request) }, sessionId)
  function add(
    sessionId: string,
    key: string,
    text: string,
    opts: {
      at?: number
      reply?: string
      hidden?: boolean
      active?: boolean
      rejected?: boolean
      draft?: boolean
      message?: Partial<AgentJournalMessageItem>
      child?: boolean
    } = {}
  ) {
    const epoch = 'trial'
    const opener = agentJournalSubmissionKey(key)
    const turnItemId = `turn-${key}`
    const target = { sessionId, epoch }
    const body: AgentJournalMessageItem = {
      kind: 'message',
      role: 'user',
      typedBy: { by: 'device', deviceId: 'dev-ava' },
      blocks: [{ type: 'text', text }],
      ...opts.message
    }
    runJournalTransaction(db, () => {
      db.prepare(
        "INSERT OR IGNORE INTO journal_chat_state(session_id,workspace_id,epoch,last_sequence,highest_fence) VALUES(?,'test',?,0,1)"
      ).run(sessionId, epoch)
      let n = Number(
        db.prepare('SELECT last_sequence FROM journal_chat_state WHERE session_id=?').get(sessionId)
          ?.last_sequence
      )
      const at = opts.at ?? n + 10
      const write = (itemId: string, content: AgentJournalRenderItem['body'], hidden = false) => {
        const item: AgentJournalRenderItem = {
          itemId,
          body: content,
          revision: 1,
          sequence: ++n,
          observedAt: at + n,
          turnScope: content.kind === 'turn' ? { kind: 'thread' } : { kind: 'turn', turnItemId },
          ...(opts.child ? { agentId: 'helper' } : {})
        }
        writeJournalDomainCurrentItem(db, target, { item, hidden, ownerFence: 1 })
      }
      write(opener, body, opts.hidden)
      if (!opts.draft) {
        const state = opts.rejected ? 'rejected' : 'accepted'
        const submission = {
          clientMessageId: key,
          providerItemId: null,
          payloadFingerprint: 'trial',
          fence: 1,
          submittedAt: at,
          resolvedAt: at,
          dispatchState: state,
          source: { kind: 'user' }
        }
        db.prepare(`INSERT INTO journal_submission_attempts(session_id,epoch,message_id,attempt_sequence,attempt_index,current,item_id,ordinal,submitted_at,accepted_sequence,submitted_sequence,fingerprint,dispatch_state,dispatch_fence,admission_body_json,payload_json)
          VALUES(?,?,?,?,0,1,?,?,?,?,?,'trial',?,1,?,?)`).run(
          sessionId,
          epoch,
          key,
          n,
          opener,
          n,
          at,
          opts.rejected ? null : n,
          n,
          state,
          JSON.stringify(body),
          JSON.stringify(submission)
        )
      }
      if (opts.reply || opts.active) {
        write(turnItemId, {
          kind: 'turn',
          turnId: key,
          userItemId: opener,
          ...(opts.active ? { state: 'running' } : { state: 'completed', outcome: 'success' })
        })
        if (opts.reply) {
          write(`reply-${key}`, {
            kind: 'message',
            role: 'assistant',
            blocks: [{ type: 'text', text: opts.reply }]
          })
        }
      }
      db.prepare('UPDATE journal_chat_state SET last_sequence=? WHERE session_id=?').run(
        n,
        sessionId
      )
    })
  }
  return { db, add, reads, close: () => db.close() }
}
