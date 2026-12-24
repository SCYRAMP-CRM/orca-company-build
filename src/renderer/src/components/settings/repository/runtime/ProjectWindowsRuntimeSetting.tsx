import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import type { Floor, FloorUpdateArgs } from '../../../../../../shared/project/project-types'

import {
  type LocalWindowsRuntimePreference,
  normalizeFloorRuntimePreference
} from '../../../../../../shared/execution-host/project-runtime-preference'
import { resolveFloorExecutionRuntime } from '../../../../../../shared/execution-host/project-execution-runtime'
import { useState } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import { Button } from '../../../ui/button'
import { SettingsRow, SettingsSegmentedControl } from '../../form-controls/SettingsFormControls'
import type { FloorRuntimeSessionSummary } from './repository-runtime-session-summary'
import { getRuntimeSessionWarning, hasActiveRuntimeSessions } from './runtime-session-warning'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { projectRuntimeRepairSentence } from '../../../../../../shared/execution-host/project-runtime-repair-message'

type FloorRuntimeSegment = LocalWindowsRuntimePreference['kind']

type FloorWindowsRuntimeSettingProps = {
  project: Floor | null
  settings: Pick<GlobalSettings, 'localWindowsRuntimeDefault'>
  isLocalWindowsProject: boolean
  wslAvailable: boolean
  wslDistros: string[]
  wslCapabilitiesLoading: boolean
  runtimeSessionSummary?: FloorRuntimeSessionSummary
  updateProject: (floorId: string, updates: FloorUpdateArgs['updates']) => void | Promise<unknown>
}

export function FloorWindowsRuntimeSetting({
  project,
  settings,
  isLocalWindowsProject,
  wslAvailable,
  wslDistros,
  wslCapabilitiesLoading,
  runtimeSessionSummary,
  updateProject
}: FloorWindowsRuntimeSettingProps): React.JSX.Element | null {
  const t = useTranslate()
  const [pendingPreference, setPendingPreference] = useState<LocalWindowsRuntimePreference | null>(
    null
  )

  if (!project || !isLocalWindowsProject) {
    return null
  }

  const preference = normalizeFloorRuntimePreference(project.localWindowsRuntimePreference)
  const selectedPreference = pendingPreference ?? preference
  const nextWslDistro = getNextFloorWslDistro(selectedPreference, settings, wslDistros)
  const resolution = resolveFloorExecutionRuntime({
    appPlatform: 'win32',
    projectId: project.id,
    projectRuntimePreference: preference,
    globalWindowsRuntimeDefault: settings.localWindowsRuntimeDefault,
    wslAvailable: wslCapabilitiesLoading ? undefined : wslAvailable,
    availableWslDistros: wslCapabilitiesLoading ? null : wslDistros
  })
  const isWslSelected = selectedPreference.kind === 'wsl'
  const distroOptions = getVisibleDistroOptions(selectedPreference, wslDistros)
  const runtimeSessionWarning = getRuntimeSessionWarning(runtimeSessionSummary, t)
  const hasRuntimeSessions = hasActiveRuntimeSessions(runtimeSessionSummary)
  const hasPendingPreference = pendingPreference !== null
  const defaultRuntimeLabel = getDefaultRuntimeLabel(settings, t)
  const commitRuntimePreference = (nextPreference: LocalWindowsRuntimePreference): void => {
    setPendingPreference(null)
    if (nextPreference.kind === 'inherit-global') {
      void updateProject(project.id, { localWindowsRuntimePreference: undefined })
      return
    }
    if (nextPreference.kind === 'windows-host') {
      void updateProject(project.id, {
        localWindowsRuntimePreference: { kind: 'windows-host' }
      })
      return
    }
    void updateProject(project.id, { localWindowsRuntimePreference: nextPreference })
  }
  const requestRuntimePreference = (nextPreference: LocalWindowsRuntimePreference): void => {
    if (sameRuntimePreference(nextPreference, preference)) {
      setPendingPreference(null)
      return
    }
    if (hasRuntimeSessions) {
      setPendingPreference(nextPreference)
      return
    }
    commitRuntimePreference(nextPreference)
  }
  const handleRuntimeChange = (value: FloorRuntimeSegment): void => {
    if (value === 'inherit-global') {
      requestRuntimePreference({ kind: 'inherit-global' })
      return
    }
    if (value === 'windows-host') {
      requestRuntimePreference({ kind: 'windows-host' })
      return
    }
    if (nextWslDistro) {
      requestRuntimePreference({ kind: 'wsl', distro: nextWslDistro })
    }
  }
  const handleDistroChange = (distro: string): void => {
    // A project already on Git for Windows keeps it; only the terminals' distro changes.
    requestRuntimePreference(
      preference.kind === 'wsl' && preference.git
        ? { kind: 'wsl', distro, git: preference.git }
        : { kind: 'wsl', distro }
    )
  }

  return (
    <section className="space-y-3">
      <SettingsRow
        label={t(
          'auto.components.settings.ProjectWindowsRuntimeSetting.projectRuntime',
          'Floor runtime'
        )}
        alignTop
        description={getFloorRuntimeDescription(resolution, t)}
        control={
          <div className="flex flex-col items-end gap-2">
            <SettingsSegmentedControl<FloorRuntimeSegment>
              ariaLabel={t(
                'auto.components.settings.ProjectWindowsRuntimeSetting.projectRuntime',
                'Floor runtime'
              )}
              value={selectedPreference.kind}
              onChange={handleRuntimeChange}
              options={[
                {
                  value: 'inherit-global',
                  label: <span className="whitespace-nowrap">{defaultRuntimeLabel}</span>
                },
                {
                  value: 'windows-host',
                  label: t(
                    'auto.components.settings.ProjectWindowsRuntimeSetting.windows',
                    'Windows'
                  )
                },
                {
                  value: 'wsl',
                  label: t('auto.components.settings.ProjectWindowsRuntimeSetting.wsl', 'WSL'),
                  disabled: wslCapabilitiesLoading || !wslAvailable || !nextWslDistro
                }
              ]}
            />
            {isWslSelected ? (
              <Select
                value={selectedPreference.kind === 'wsl' ? selectedPreference.distro : ''}
                onValueChange={handleDistroChange}
                disabled={wslCapabilitiesLoading || !wslAvailable}
              >
                <SelectTrigger size="sm" className="w-full min-w-52">
                  <SelectValue
                    placeholder={t(
                      'auto.components.settings.ProjectWindowsRuntimeSetting.selectDistro',
                      'Select distro'
                    )}
                  />
                </SelectTrigger>
                <SelectContent>
                  {distroOptions.map((distro) => (
                    <SelectItem key={distro} value={distro}>
                      {distro}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </div>
        }
      />
      <p className="text-xs text-muted-foreground">
        {t(
          'auto.components.settings.ProjectWindowsRuntimeSetting.runtimeChangeHelp',
          'Runtime changes apply to new terminals, agent checks, and skill discovery for this floor. Existing terminals keep their current runtime.'
        )}
      </p>
      {runtimeSessionWarning ? (
        <p className="text-xs text-muted-foreground">{runtimeSessionWarning}</p>
      ) : null}
      {hasPendingPreference ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <p className="mr-auto text-xs text-muted-foreground">
            {t(
              'auto.components.settings.ProjectWindowsRuntimeSetting.pendingRuntimeChange',
              'Runtime change pending. New floor work will use the selected runtime after you apply.'
            )}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setPendingPreference(null)}
          >
            {t('auto.components.settings.ProjectWindowsRuntimeSetting.cancel', 'Cancel')}
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => {
              if (pendingPreference) {
                commitRuntimePreference(pendingPreference)
              }
            }}
          >
            {t(
              'auto.components.settings.ProjectWindowsRuntimeSetting.applyRuntimeChange',
              'Apply runtime change'
            )}
          </Button>
        </div>
      ) : null}
    </section>
  )
}

function sameRuntimePreference(
  left: LocalWindowsRuntimePreference,
  right: LocalWindowsRuntimePreference
): boolean {
  if (left.kind !== right.kind) {
    return false
  }
  return left.kind !== 'wsl' || left.distro === (right.kind === 'wsl' ? right.distro : null)
}

function getNextFloorWslDistro(
  preference: LocalWindowsRuntimePreference,
  settings: Pick<GlobalSettings, 'localWindowsRuntimeDefault'>,
  wslDistros: readonly string[]
): string | null {
  if (preference.kind === 'wsl') {
    return preference.distro
  }
  const globalDistro =
    settings.localWindowsRuntimeDefault.kind === 'wsl'
      ? settings.localWindowsRuntimeDefault.distro
      : null
  if (globalDistro?.trim()) {
    return globalDistro.trim()
  }
  return wslDistros.find((distro) => distro.trim().length > 0) ?? null
}

function getVisibleDistroOptions(
  preference: LocalWindowsRuntimePreference,
  wslDistros: readonly string[]
): string[] {
  const options = [...wslDistros]
  if (preference.kind === 'wsl' && !options.includes(preference.distro)) {
    return [preference.distro, ...options]
  }
  return options
}

function getDefaultRuntimeLabel(
  settings: Pick<GlobalSettings, 'localWindowsRuntimeDefault'>,
  t: Translate = translate
): string {
  const runtimeLabel =
    settings.localWindowsRuntimeDefault.kind === 'wsl'
      ? t('auto.components.settings.ProjectWindowsRuntimeSetting.wsl', 'WSL')
      : t('auto.components.settings.ProjectWindowsRuntimeSetting.windows', 'Windows')

  return t(
    'auto.components.settings.ProjectWindowsRuntimeSetting.defaultRuntime',
    'Default ({{value0}})',
    { value0: runtimeLabel }
  )
}

function getFloorRuntimeDescription(
  resolution: ReturnType<typeof resolveFloorExecutionRuntime>,
  t: Translate = translate
): string {
  if (resolution.status === 'repair-required') {
    return projectRuntimeRepairSentence(resolution.repair, translate)
  }

  if (resolution.runtime.kind === 'wsl') {
    return resolution.runtime.reason === 'global-default'
      ? t(
          'auto.components.settings.ProjectWindowsRuntimeSetting.inheritedWsl',
          'No floor override. General settings select {{value0}} via WSL.',
          { value0: resolution.runtime.distro }
        )
      : t(
          'auto.components.settings.ProjectWindowsRuntimeSetting.projectWsl',
          'This floor runs in {{value0}} via WSL.',
          { value0: resolution.runtime.distro }
        )
  }

  return resolution.runtime.reason === 'global-default'
    ? t(
        'auto.components.settings.ProjectWindowsRuntimeSetting.inheritedWindows',
        'No floor override. General settings select Windows.'
      )
    : t(
        'auto.components.settings.ProjectWindowsRuntimeSetting.projectWindows',
        'This floor runs on Windows.'
      )
}
