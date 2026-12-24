import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, KeyRound } from 'lucide-react'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { useAppStore } from '@/store/index'
import { checkFloorSecretsReadiness } from '@/lib/project-secrets/project-secret-host-client'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'

type FloorSecretsMissingBannerProps = {
  repoId: string
  projectId?: string
  hostId?: ExecutionHostId
}

export function FloorSecretsMissingBanner({
  repoId,
  projectId,
  hostId
}: FloorSecretsMissingBannerProps): React.JSX.Element | null {
  const t = useTranslate()
  const floors = useAppStore((s) => s.projects)
  const floorHostSetups = useAppStore((s) => s.projectHostSetups)
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)

  const floor = useMemo(() => {
    if (projectId) {
      return floors.find((entry) => entry.id === projectId) ?? null
    }
    const setup = floorHostSetups.find((entry) => entry.repoId === repoId)
    return setup ? (floors.find((entry) => entry.id === setup.projectId) ?? null) : null
  }, [floors, floorHostSetups, projectId, repoId])

  const requiredDeclarations = useMemo(
    () => (floor?.config?.secretDeclarations ?? []).filter((d) => d.required !== false),
    [floor?.config?.secretDeclarations]
  )

  const [unboundNames, setUnboundNames] = useState<string[]>([])
  const [failedNames, setFailedNames] = useState<string[]>([])
  const [checkFailed, setCheckFailed] = useState(false)

  useEffect(() => {
    if (!floor || requiredDeclarations.length === 0) {
      setUnboundNames([])
      setFailedNames([])
      setCheckFailed(false)
      return
    }
    let cancelled = false
    void checkFloorSecretsReadiness(
      {
        projectId: floor.id,
        declarations: requiredDeclarations
      },
      hostId
    )
      .then((res) => {
        if (cancelled) {
          return
        }
        setCheckFailed(false)
        setUnboundNames(
          res.entries
            .filter((entry) => entry.required && entry.status === 'missing-binding')
            .map((entry) => entry.name)
        )
        setFailedNames(
          res.entries
            .filter(
              (entry) =>
                entry.required && entry.status !== 'resolved' && entry.status !== 'missing-binding'
            )
            .map((entry) => entry.name)
        )
      })
      .catch(() => {
        if (!cancelled) {
          setUnboundNames([])
          setFailedNames([])
          setCheckFailed(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [floor, requiredDeclarations, hostId])

  const affectedNames = [...unboundNames, ...failedNames]
  if (!floor || (!checkFailed && affectedNames.length === 0)) {
    return null
  }

  const titleText = checkFailed
    ? t(
        'sourceControl.projectSecrets.checkFailedTitle',
        'Could not check required secrets on this host'
      )
    : unboundNames.length > 0 && failedNames.length === 0
      ? t('sourceControl.projectSecrets.missingTitle', '{{count}} required secret(s) unbound', {
          count: unboundNames.length
        })
      : failedNames.length > 0 && unboundNames.length === 0
        ? t(
            'sourceControl.projectSecrets.failedTitle',
            '{{count}} required secret(s) failed to resolve',
            { count: failedNames.length }
          )
        : t(
            'sourceControl.projectSecrets.attentionTitle',
            '{{count}} required secret(s) need attention',
            { count: affectedNames.length }
          )

  return (
    <div
      role="status"
      className="mx-2 mt-2 flex items-start justify-between gap-2 rounded-md border border-annotation-highlight/35 bg-annotation-highlight/10 px-2.5 py-2"
    >
      <div className="flex min-w-0 items-start gap-2">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-annotation-highlight" />
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground">{titleText}</p>
          {affectedNames.length > 0 ? (
            <p className="truncate font-mono text-2xs text-muted-foreground">
              {affectedNames.join(', ')}
            </p>
          ) : null}
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={() => {
          openSettingsTarget({ pane: 'repo', repoId, sectionId: 'project-secrets' })
          useAppStore.getState().openSettingsPage()
        }}
      >
        <KeyRound className="size-3" />
        {t('sourceControl.projectSecrets.configure', 'Configure')}
      </Button>
    </div>
  )
}
