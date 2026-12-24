import { useState } from 'react'
import { z } from 'zod'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'

const operation = z.enum(['chat.read', 'chat.send'])
export const shareSchema = z.object({
  botId: z.string(),
  accountId: z.string(),
  shareId: z.string(),
  name: z.string()
})
export const devGrantSchema = z.object({
  id: z.string(),
  crmUserId: z.string(),
  organizationId: z.string(),
  tailscaleLogin: z.string(),
  botId: z.string(),
  accountId: z.string(),
  shareId: z.string(),
  operations: z.array(operation),
  expiresAt: z.number(),
  revokedAt: z.number().optional()
})
export type DevAccessGrant = z.infer<typeof devGrantSchema>

export function DevTailscaleGrantControls({
  grants,
  shares,
  saving,
  onSave
}: {
  grants: DevAccessGrant[]
  shares: z.infer<typeof shareSchema>[]
  saving: boolean
  onSave: (next: DevAccessGrant[]) => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [subject, setSubject] = useState('')
  const [tenant, setTenant] = useState('')
  const [login, setLogin] = useState('')
  const [workspace, setWorkspace] = useState('')
  const selected = shares.find((share) => share.shareId === workspace)
  const [selectedOperation, setSelectedOperation] = useState<z.infer<typeof operation>>('chat.read')
  const [days, setDays] = useState('1')

  const addGrant = async (): Promise<void> => {
    const duration = Number(days)
    if (
      !subject.trim() ||
      !tenant.trim() ||
      !login.trim().includes('@') ||
      !selected ||
      !Number.isInteger(duration) ||
      duration < 1 ||
      duration > 30
    ) {
      return
    }
    const accepted = await onSave([
      ...grants,
      {
        id: createNonSecureContextUuid(),
        crmUserId: subject.trim(),
        organizationId: tenant.trim(),
        tailscaleLogin: login.trim().toLowerCase(),
        botId: selected.botId,
        accountId: selected.accountId,
        shareId: selected.shareId,
        operations: selectedOperation === 'chat.read' ? ['chat.read'] : ['chat.read', 'chat.send'],
        expiresAt: Date.now() + duration * 24 * 60 * 60 * 1000
      }
    ])
    if (accepted) {
      setSubject('')
      setTenant('')
      setLogin('')
      setWorkspace('')
    }
  }

  const revokeGrant = async (id: string): Promise<void> => {
    await onSave(
      grants.map((grant) => (grant.id === id ? { ...grant, revokedAt: Date.now() } : grant))
    )
  }

  return (
    <div className="space-y-4 border-t border-border pt-4">
      <div>
        <p className="text-sm font-medium">
          {t('settings.devices.skipPairing.grantControls', 'Grant store controls')}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t(
            'settings.devices.skipPairing.grantHint',
            'Match a CRM account and tenant to one Tailscale login and one accepted share. Access works across PCs signed in to that account.'
          )}
        </p>
      </div>
      {grants.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {grants.map((grant) => (
            <li
              key={grant.id}
              className="flex flex-wrap items-start justify-between gap-3 p-3 text-xs"
            >
              <div className="min-w-0 space-y-1 break-all">
                <p className="font-medium text-foreground">
                  {grant.crmUserId} · {grant.organizationId}
                </p>
                <p className="text-muted-foreground">{grant.tailscaleLogin}</p>
                <p className="text-muted-foreground">
                  {grant.botId} · {grant.operations.join(', ')}
                </p>
                <p className="text-muted-foreground">
                  {grant.revokedAt
                    ? t('settings.devices.skipPairing.revoked', 'Revoked')
                    : t('settings.devices.skipPairing.expires', 'Expires {{date}}', {
                        date: new Date(grant.expiresAt).toLocaleDateString(locale)
                      })}
                </p>
              </div>
              {!grant.revokedAt ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => void revokeGrant(grant.id)}
                >
                  {t('settings.devices.skipPairing.revoke', 'Revoke')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t('settings.devices.skipPairing.noGrants', 'No grants configured.')}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="dev-grant-subject">
            {t('settings.devices.skipPairing.subject', 'CRM subject ID')}
          </Label>
          <Input
            id="dev-grant-subject"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            maxLength={128}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="dev-grant-tenant">
            {t('settings.devices.skipPairing.tenant', 'CRM tenant ID')}
          </Label>
          <Input
            id="dev-grant-tenant"
            value={tenant}
            onChange={(event) => setTenant(event.target.value)}
            maxLength={128}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="dev-grant-login">
            {t('settings.devices.skipPairing.login', 'Tailscale login')}
          </Label>
          <Input
            id="dev-grant-login"
            type="email"
            value={login}
            onChange={(event) => setLogin(event.target.value)}
            maxLength={320}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="dev-grant-workspace">
            {t('settings.devices.skipPairing.workspace', 'Accepted bot share')}
          </Label>
          <select
            id="dev-grant-workspace"
            value={workspace}
            className="flex h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm"
            onChange={(event) => setWorkspace(event.target.value)}
          >
            <option value="">
              {t('settings.devices.skipPairing.choose', 'Choose a shared agent')}
            </option>
            {shares.map((share) => (
              <option key={share.shareId} value={share.shareId}>
                {share.name} · {share.accountId}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="dev-grant-operation">
            {t('settings.devices.skipPairing.operation', 'Operation')}
          </Label>
          <select
            id="dev-grant-operation"
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={selectedOperation}
            onChange={(event) => setSelectedOperation(operation.parse(event.target.value))}
          >
            {operation.options.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="dev-grant-days">
            {t('settings.devices.skipPairing.duration', 'Duration in days')}
          </Label>
          <Input
            id="dev-grant-days"
            type="number"
            min={1}
            max={30}
            value={days}
            onChange={(event) => setDays(event.target.value)}
          />
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={
          saving ||
          !subject.trim() ||
          !tenant.trim() ||
          !login.trim().includes('@') ||
          !selected ||
          !Number.isInteger(Number(days)) ||
          Number(days) < 1 ||
          Number(days) > 30
        }
        onClick={() => void addGrant()}
      >
        {t('settings.devices.skipPairing.addGrant', 'Add grant')}
      </Button>
    </div>
  )
}
