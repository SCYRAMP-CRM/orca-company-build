// Trusted local recovery for Agents (run by the person who owns this PC's Orca profile, with the Orca server STOPPED).
// Provisioning is remembered in the profile's bot-items.sqlite; losing or damaging <profile>\agents\device-bindings.json never lifts
// it. This is the one deliberate way back to today's behavior (every paired device keeps full rights):
//   node reset-agents-provisioning.mjs --profile <profile folder> --confirm RESET
// Nothing else is touched: users, bindings, templates, instances and issues stay.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const args = process.argv.slice(2)
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined)
const profile = value('--profile')
if (!profile || value('--confirm') !== 'RESET') {
  console.error(
    'Usage: node reset-agents-provisioning.mjs --profile <profile folder> --confirm RESET   (stop the Orca server first)'
  )
  process.exit(2)
}
const file = join(profile, 'bot-items.sqlite')
if (!existsSync(file)) {
  console.error(`No bot-items.sqlite in ${profile}.`)
  process.exit(1)
}
const db = new DatabaseSync(file)
try {
  db.exec('PRAGMA busy_timeout = 2000')
  const had = db.prepare("SELECT 1 FROM agents_meta WHERE key = 'provisioned_at'").get()
  db.prepare("DELETE FROM agents_meta WHERE key = 'provisioned_at'").run()
  console.log(
    had
      ? 'Agents provisioning removed: paired devices keep full rights again. Delete device-bindings.json too, or it provisions again.'
      : 'Agents was not provisioned on this profile.'
  )
} catch (error) {
  console.error('Could not change the database (is the Orca server still running?):', error.message)
  process.exit(1)
} finally {
  db.close()
}
