import { useState } from 'react'
import { ArrowUp, Check, ChevronDown, Folder } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTouchKeyDevice } from '@/lib/phone-layout/phone-layout'
import { useSearchBox } from './AgentsContext'
import { failureNoticeFor } from './AgentsUi'
import type { AgentsCall, FloorOption } from './agents-api'
import { useAgentsPaged } from './use-agents-data'
import type { QuickRoute } from './use-quick-question'

type Props = {
  call: AgentsCall
  instanceId: string
  route: QuickRoute
  choose: (next: QuickRoute) => void
}

export function QuickRoutePicker(props: Props): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const touch = useTouchKeyDevice()
  const { route, choose } = props
  const selected = typeof route === 'object' ? route : null
  const floor = t('agents.quick.floor', 'Floor')
  return (
    <div
      role="group"
      aria-label={t('agents.quick.route', 'Send to')}
      className="flex min-w-0 items-center gap-0.5 rounded-lg bg-muted p-0.5"
    >
      <Button
        type="button"
        size="xs"
        className="h-8 pointer-coarse:h-10"
        variant={route === 'auto' ? 'outline' : 'ghost-inset'}
        aria-pressed={route === 'auto'}
        onClick={() => choose('auto')}
      >
        {t('agents.quick.auto', 'Auto')}
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="xs"
            variant={selected ? 'outline' : 'ghost-inset'}
            aria-pressed={!!selected}
            className="h-8 min-w-0 shrink pointer-coarse:h-10"
          >
            <span className="min-w-0 truncate">{selected?.name ?? floor}</span>
            <ChevronDown aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          tone="panel"
          className="z-[70] w-72 max-w-[calc(100vw-1.5rem)]"
          collisionPadding={8}
          onOpenAutoFocus={(event) => {
            if (touch) {
              event.preventDefault()
            }
          }}
        >
          <QuickFloorList
            call={props.call}
            instanceId={props.instanceId}
            selected={selected?.id}
            choose={(next) => {
              choose(next)
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
      <Button
        type="button"
        size="xs"
        className="h-8 pointer-coarse:h-10"
        variant={route === 'home' ? 'outline' : 'ghost-inset'}
        aria-pressed={route === 'home'}
        onClick={() => choose('home')}
      >
        {t('agents.quick.home', 'Home')}
      </Button>
    </div>
  )
}

function QuickFloorList({
  call,
  instanceId,
  selected,
  choose
}: Pick<Props, 'call' | 'instanceId'> & {
  selected?: string
  choose: (next: FloorOption) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { text, query, setText } = useSearchBox()
  const page = useAgentsPaged(
    (cursor) => call('agents.floors.listForInstance', { instanceId, query, limit: 30, cursor }),
    (row) => row.floorId,
    [call, instanceId, query]
  )
  const loading = page.status === 'loading' || query !== text.trim()
  const linked = distinctLabels(
    page.items
      .filter((row) => row.state === 'linked' && row.instanceId === instanceId)
      .map((row) => ({ id: row.floorId, name: row.floorName || row.floorId }))
  )
  const label = t('agents.quick.search', 'Search linked Floors')
  return (
    <Command
      shouldFilter={false}
      label={label}
      className="max-h-[var(--radix-popover-content-available-height)]"
    >
      <CommandInput
        variant="picker"
        aria-label={label}
        placeholder={label}
        value={text}
        onValueChange={setText}
        maxLength={120}
      />
      <CommandList className="max-h-56">
        {loading ? (
          <p role="status" className="px-2 py-3 text-sm text-muted-foreground">
            {t('agents.state.loading', 'Loading…')}
          </p>
        ) : page.failure ? (
          failureNoticeFor(page.failure, page.reload, t)
        ) : !linked.length ? (
          <p role="status" className="px-2 py-3 text-sm text-muted-foreground">
            {query
              ? t('agents.floors.noMatch', 'No Floor matches.')
              : t('agents.floors.none', 'Not assigned to any Floor yet.')}
          </p>
        ) : (
          <CommandGroup>
            {linked.map((link) => (
              <CommandItem
                key={link.id}
                value={link.id}
                density="picker"
                selection="palette"
                onSelect={() => choose(link)}
              >
                <Folder aria-hidden />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{link.name}</span>
                {selected === link.id ? <Check aria-hidden /> : null}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {page.hasMore && !loading && !page.failure ? (
          <CommandItem selection="palette" disabled={page.loadingMore} onSelect={page.loadMore}>
            {page.loadingMore
              ? t('agents.state.loading', 'Loading…')
              : t('agents.list.more', 'Show more')}
          </CommandItem>
        ) : null}
      </CommandList>
    </Command>
  )
}

function distinctLabels(floors: FloorOption[]): FloorOption[] {
  const counts = new Map<string, number>()
  const key = (name: string) => name.normalize('NFKC').trim().toLowerCase()
  for (const { name } of floors) {
    const label = key(name)
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return floors.map((floor) =>
    counts.get(key(floor.name)) === 1
      ? floor
      : {
          id: floor.id,
          name: `${floor.name} · ${floor.id}`
        }
  )
}

export function QuickFloorChoices({
  floors,
  send
}: {
  floors: FloorOption[]
  send: (floor: FloorOption) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(20)
  const results = distinctLabels(floors).filter(({ name }) =>
    name.toLowerCase().includes(query.trim().toLowerCase())
  )
  if (!floors.length) {
    return (
      <p role="status">
        {t(
          'agents.quick.noFloor',
          'No linked Floor is available. Choose Home to send this question there.'
        )}
      </p>
    )
  }
  const label = t('agents.quick.search', 'Search linked Floors')
  return (
    <>
      <p role="status">{t('agents.quick.clarify', 'Which Floor should receive this question?')}</p>
      {floors.length > 6 ? (
        <Input
          type="search"
          aria-label={label}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(20)
          }}
          placeholder={label}
        />
      ) : null}
      <div className="scrollbar-sleek flex max-h-40 flex-wrap gap-2 overflow-y-auto">
        {results.length === 0 ? (
          <p className="text-muted-foreground">{t('agents.floors.noMatch', 'No Floor matches.')}</p>
        ) : null}
        {results.slice(0, limit).map((floor) => (
          <Button
            key={floor.id}
            type="button"
            size="sm"
            variant="outline"
            className="h-auto min-h-8 max-w-full whitespace-normal pointer-coarse:min-h-11"
            onClick={() => send(floor)}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">{floor.name}</span>
            <ArrowUp aria-hidden className="size-3.5" />
          </Button>
        ))}
        {results.length > limit ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setLimit(limit + 20)}>
            {t('agents.list.more', 'Show more')}
          </Button>
        ) : null}
      </div>
    </>
  )
}
