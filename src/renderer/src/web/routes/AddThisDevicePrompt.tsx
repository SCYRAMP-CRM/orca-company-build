import { useEffect, useId, useState } from 'react'
import { MonitorSmartphone } from 'lucide-react'
import type { ChatNamesStatus } from '../../../../shared/chat-names/chat-names-contract'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { crmBrowserGateEnabled } from './crm-profile-store'
import { connectChatNames, makeChatNamesCode, readChatNames } from './web-chat-names-client'
import { planAddDevice, type AddDevicePlan } from './add-device-decision'
import {
  cleanDeviceName,
  createDevicesClient,
  DevicesError,
  type DevicesClient
} from './web-devices-client'

const NOT_NOW_KEY = 'orca-add-this-device-not-now'

export type AddDeviceDeps = {
  signedIn: () => boolean
  readStatus: () => Promise<ChatNamesStatus>
  connect: (code: string) => Promise<ChatNamesStatus>
  makeCode: () => Promise<string>
  client: DevicesClient
  /** "Not now" lasts for this browser tab only, so the prompt comes back the next time Orca is opened. */
  notNow: { read: () => boolean; write: () => void }
}

function tabNotNow(): AddDeviceDeps['notNow'] {
  return {
    read: () => {
      try {
        return sessionStorage.getItem(NOT_NOW_KEY) === '1'
      } catch {
        return false
      }
    },
    write: () => {
      try {
        sessionStorage.setItem(NOT_NOW_KEY, '1')
      } catch {
        // Without storage the prompt simply stays closed until the page is opened again.
      }
    }
  }
}

function defaultDeps(): AddDeviceDeps {
  return {
    signedIn: crmBrowserGateEnabled,
    readStatus: readChatNames,
    connect: connectChatNames,
    makeCode: makeChatNamesCode,
    client: createDevicesClient(),
    notNow: tabNotNow()
  }
}

type Phase = 'form' | 'working' | 'done'
type Failure = 'code' | 'failed' | 'signed-out' | null

/**
 * Offers to put the computer that runs this Orca on the person's CRM device list. It looks once when the page
 * opens and once per press: no timer, no repeated check, no online or offline state.
 */
export function AddThisDevicePrompt({
  deps
}: {
  deps?: Partial<AddDeviceDeps>
}): React.JSX.Element | null {
  const t = useTranslate()
  const titleId = useId()
  const [resolved] = useState<AddDeviceDeps>(() => ({ ...defaultDeps(), ...deps }))
  const [plan, setPlan] = useState<AddDevicePlan>({ kind: 'none' })
  const [phase, setPhase] = useState<Phase>('form')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [failure, setFailure] = useState<Failure>(null)
  const [addedAs, setAddedAs] = useState('')

  useEffect(() => {
    let alive = true
    void (async () => {
      if (resolved.notNow.read()) {
        return
      }
      try {
        const signedIn = resolved.signedIn()
        const status = await resolved.readStatus()
        // Only a signed-in page can read the list; without a sign-in nothing is requested from the CRM here.
        const devices = signedIn ? await resolved.client.list().catch((): null => null) : null
        const next = planAddDevice({ signedIn, status, devices })
        if (alive && next.kind !== 'none') {
          setPlan(next)
          setName(next.name)
        }
      } catch {
        // Orca on this computer cannot be reached from this page yet: nothing to offer.
      }
    })()
    return () => {
      alive = false
    }
  }, [resolved])

  if (plan.kind === 'none') {
    return null
  }

  const close = (): void => setPlan({ kind: 'none' })
  const notNow = (): void => {
    resolved.notNow.write()
    close()
  }

  const add = async (): Promise<void> => {
    const chosen = cleanDeviceName(name)
    if (plan.kind !== 'code' && !chosen) {
      setFailure('failed')
      return
    }
    setPhase('working')
    setFailure(null)
    try {
      if (plan.kind === 'register') {
        await resolved.client.register({ deviceId: plan.deviceId, name: chosen })
        setAddedAs(chosen)
      } else if (plan.kind === 'connect') {
        // Linking sends this computer's chat names, which already lists it under the hostname; the name the
        // person typed then replaces that.
        const status = await resolved.connect(await resolved.makeCode())
        if (!status.connected || !status.thisDeviceId) {
          throw new DevicesError('failed', 'This computer could not be linked')
        }
        // Linked: a retry after a failed rename must not make another code.
        setPlan({ kind: 'register', deviceId: status.thisDeviceId, name: plan.name })
        await resolved.client.register({ deviceId: status.thisDeviceId, name: chosen })
        setAddedAs(chosen)
      } else {
        const status = await resolved.connect(code.trim())
        if (!status.connected) {
          setFailure('code')
          setPhase('form')
          return
        }
        setAddedAs(status.thisComputerName)
      }
      setPhase('done')
    } catch (error) {
      setFailure(
        error instanceof DevicesError && error.kind === 'signed-out'
          ? 'signed-out'
          : plan.kind === 'code'
            ? 'code'
            : 'failed'
      )
      setPhase('form')
    }
  }

  const working = phase === 'working'
  return (
    <div
      role="dialog"
      aria-labelledby={titleId}
      data-add-this-device=""
      className="fixed inset-x-3 bottom-3 z-50 flex max-w-sm flex-col gap-3 rounded-lg border border-border bg-card p-4 text-sm text-card-foreground shadow-lg sm:right-3 sm:left-auto"
    >
      <div className="flex items-start gap-2">
        <MonitorSmartphone size={16} className="mt-0.5 shrink-0" aria-hidden />
        <h2 id={titleId} className="min-w-0 text-sm font-semibold">
          {phase === 'done'
            ? t('web.devices.doneTitle', 'This device is added')
            : t('web.devices.title', 'Add this device')}
        </h2>
      </div>

      {phase === 'done' ? (
        <>
          <p className="text-muted-foreground">
            {t(
              'web.devices.doneBody',
              '{{name}} is on your CRM device list. You can rename it on the CRM page User-wise devices.',
              { name: addedAs }
            )}
          </p>
          <div className="flex justify-end">
            <Button size="sm" onClick={close}>
              {t('web.devices.close', 'Close')}
            </Button>
          </div>
        </>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void add()
          }}
        >
          <p className="text-muted-foreground">
            {plan.kind === 'code'
              ? t(
                  'web.devices.bodyCode',
                  'List this computer under your CRM account. Make a one-time code on a computer where you are signed in to the CRM (Orca, All chats, Make a code for another computer) and paste it here.'
                )
              : t(
                  'web.devices.body',
                  'List the computer that runs this Orca under your CRM account, so its chats show with its name.'
                )}
          </p>
          {plan.kind === 'code' ? (
            <>
              <p className="text-xs text-muted-foreground">
                {t('web.devices.listedAs', 'It will be listed as {{name}}.', { name: plan.name })}
              </p>
              <Input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                aria-label={t('web.devices.codeLabel', 'One-time code')}
                placeholder={t('web.devices.codeLabel', 'One-time code')}
                autoComplete="off"
                spellCheck={false}
                disabled={working}
              />
            </>
          ) : (
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t('web.devices.nameLabel', 'Device name')}
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={200}
                autoComplete="off"
                disabled={working}
              />
            </label>
          )}
          {failure ? (
            <p role="alert" className="text-xs text-destructive">
              {failure === 'code'
                ? t('web.devices.codeFailed', 'Could not add this device. Check the code.')
                : failure === 'signed-out'
                  ? t('web.devices.signedOut', 'Your CRM sign-in has ended. Sign in again.')
                  : t('web.devices.failed', 'Could not add this device. Try again.')}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={working} onClick={notNow}>
              {t('web.devices.notNow', 'Not now')}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={working || (plan.kind === 'code' ? !code.trim() : !cleanDeviceName(name))}
            >
              {t('web.devices.add', 'Add')}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
