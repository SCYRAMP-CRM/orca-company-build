import { open } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  maintenanceRequest,
  OWNER_TEMPLATE_MAINTENANCE,
  type MaintenanceResult
} from '../../shared/agents/owner-template-maintenance'
import type { CommandHandler } from '../dispatch/dispatch'
import { rejectRemoteSelectionFlags } from '../dispatch/remote-selection-flag-rejection'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'

async function readManifest(path: string): Promise<unknown> {
  try {
    const file = await open(path, 'r')
    try {
      const stat = await file.stat()
      if (stat.isFile() && stat.size <= 65536) {
        return JSON.parse((await file.readFile('utf8')).replace(/^\uFEFF/, ''))
      }
    } finally {
      await file.close()
    }
  } catch {
    // Never echo the supplied path, parser excerpts or manifest in errors.
  }
  throw new RuntimeClientError(
    'invalid_argument',
    'Expected a readable JSON manifest of at most 64 KiB.'
  )
}

export const OWNER_TEMPLATE_HANDLERS: Record<string, CommandHandler> = {
  'serve owner-templates': async ({ client, flags, cwd, json }) => {
    rejectRemoteSelectionFlags(flags, 'local owner template maintenance.')
    if (
      client.isRemote ||
      process.env.ORCA_PAIRING_CODE ||
      process.env.ORCA_REMOTE_PAIRING ||
      process.env.ORCA_ENVIRONMENT
    ) {
      throw new RuntimeClientError(
        'forbidden',
        'Use the local owner CLI without a remote selection.'
      )
    }
    const path = flags.get('manifest')
    const dryRun = flags.get('dry-run') === true
    if (typeof path !== 'string' || !path || dryRun === flags.has('confirm')) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Supply --manifest and exactly one of --dry-run or --confirm <review-id>.'
      )
    }
    const parsed = maintenanceRequest.safeParse({
      manifest: await readManifest(resolve(cwd, path)),
      action: flags.get('action'),
      review: dryRun ? { dryRun } : { dryRun, confirm: flags.get('confirm') }
    })
    if (!parsed.success) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Invalid owner template manifest, action or review ID.'
      )
    }
    const reply = await client.call<MaintenanceResult>(OWNER_TEMPLATE_MAINTENANCE, parsed.data, {
      timeoutMs: 30_000
    })
    printResult(reply, json, (result) =>
      [
        result.dryRun ? 'Dry run. No changes made.' : 'Owner template maintenance complete.',
        ...result.rows.map((row) =>
          [
            row.instanceId,
            row.expectedName,
            row.engine,
            ...(row.itemCount !== undefined ? [String(row.itemCount), 'reviewed items'] : []),
            result.dryRun && row.change === 'protected'
              ? 'would preserve this private item and protect later items for this instance'
              : result.dryRun && row.change === 'registered'
                ? 'would register'
                : result.dryRun && row.change === 'renamed'
                  ? 'would rename template'
                  : result.dryRun && row.change === 'indexed'
                    ? 'would index'
                    : result.dryRun && row.change === 'created'
                      ? 'would create'
                      : result.dryRun && row.change === 'reverted'
                        ? 'would revert'
                        : row.change
          ].join('  ')
        ),
        ...(result.reviewId ? [`Review ID ${result.reviewId}`] : [])
      ].join('\n')
    )
  }
}
