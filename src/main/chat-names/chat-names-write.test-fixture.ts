import type { ChatNamesWrite } from './chat-names-state-file'
import { handleBotsDbRequest } from '../bots/db-worker/bots-db-worker-entry'
export const writeFixture: ChatNamesWrite = async (path, op, value) => {
  const result = handleBotsDbRequest({ id: 1, store: 'chatNames', path, op, args: [value] })
  if (!result.ok) {
    throw new Error(result.error)
  }
}
