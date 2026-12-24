import { FolderKanban, KeyRound } from 'lucide-react'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotUpdateParams } from '../../../../../shared/rpc-contract/bots-params'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { BotFloorMark } from '../BotProjectPicker'
import { SettingsInsetGroup, SettingsInsetRow } from './BotSettingsRows'

type BotFloorBindingGroupProps = {
  bot: Bot
  update: (updates: BotUpdateParams['updates']) => Promise<Bot | null>
}

const STANDALONE_VALUE = '__standalone__'

export function BotFloorBindingGroup({
  bot,
  update
}: BotFloorBindingGroupProps): React.JSX.Element {
  const t = useTranslate()
  const floors = useAppStore((state) => state.projects)
  const boundFloor = floors.find((entry) => entry.id === bot.projectId) ?? null
  const declaredSecrets = boundFloor?.config?.secretDeclarations ?? []
  const grantedSet = new Set(bot.projectSecretGrants ?? [])

  const handleFloorChange = (value: string): void => {
    if (value === STANDALONE_VALUE) {
      void update({ projectId: null, projectSecretGrants: [] })
      return
    }
    // Reset secret grants when switching projects so secrets never carry over implicitly.
    void update({ projectId: value, projectSecretGrants: [] })
  }

  const handleToggleSecretGrant = (name: string): void => {
    const next = grantedSet.has(name)
      ? [...grantedSet].filter((entry) => entry !== name)
      : [...grantedSet, name]
    void update({ projectSecretGrants: next })
  }

  return (
    <SettingsInsetGroup title={t('bots.settingsView.project', 'Floor')}>
      <SettingsInsetRow
        icon={boundFloor ? <BotFloorMark project={boundFloor} /> : <FolderKanban />}
        title={t('bots.settingsView.boundProject', 'Bound floor')}
        detail={t(
          'bots.settingsView.boundProjectDetail',
          'Optional. Leave unset to keep this agent as a standalone folder agent.'
        )}
        wrapDetail
        wrapEnd="select"
        end={
          <Select
            value={boundFloor ? boundFloor.id : STANDALONE_VALUE}
            onValueChange={handleFloorChange}
          >
            <SelectTrigger size="xs" className="max-w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={STANDALONE_VALUE}>
                {t('bots.settingsView.standaloneBot', 'None (standalone)')}
              </SelectItem>
              {floors.map((floor) => (
                <SelectItem key={floor.id} value={floor.id} textValue={floor.displayName}>
                  <span className="inline-flex items-center gap-2">
                    <BotFloorMark project={floor} />
                    <span className="truncate">{floor.displayName}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      {boundFloor && declaredSecrets.length > 0
        ? declaredSecrets.map((decl) => (
            <SettingsInsetRow
              key={decl.name}
              icon={<KeyRound />}
              title={decl.name}
              detail={
                decl.description ??
                t(
                  'bots.settingsView.secretGrantDetail',
                  'Allow this agent to use this floor secret during owner-approved runs.'
                )
              }
              end={
                <Switch
                  size="compact"
                  checked={grantedSet.has(decl.name)}
                  aria-label={decl.name}
                  onCheckedChange={() => handleToggleSecretGrant(decl.name)}
                />
              }
            />
          ))
        : null}
    </SettingsInsetGroup>
  )
}
