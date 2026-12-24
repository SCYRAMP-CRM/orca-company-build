// The open item in the list's place: the back row over the item with its Issue and Steps tabs, and its
// place in the list with ↑ ↓ to the previous and next item in the comment box's tool row. Esc, and
// Back's chord (Cmd+[ / Alt+Left), go back
// from anywhere in it; ⌥⌘↑ / ⌥⌘↓ step, even while typing. Typing or dictating anywhere in it goes to the
// comment box. A step keeps focus on the arrow or the comment box it came from; offline only the item is off.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslate } from '@/i18n/use-translate'
import { useLatestHandler } from '@/lib/use-latest-handler'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItem } from '../../../../../shared/bots/bot-items'
import { BotItemView } from './BotItemView'
import {
  BotItemFaceControls,
  BotItemMaximized,
  takeBotItemStepsKey,
  type BotItemFace
} from './BotItemPaneFaces'
import { BotItemStepsView } from './BotItemStepsView'
import type { BotItemCommentBoxHandle } from './use-bot-item-comment-box-handle'
import { canBotItemPaneTakeFocus, handleBotItemPaneKeyDown } from './bot-item-comment-typing'
import { registerDictationInputOwner } from '../../dictation/dictation-insertion-target'
import { BotItemsReadFailed } from './BotItemsReadFailed'
import { BotItemBackRow } from './BotItemBackRow'
import type { BotItemWalkState } from './use-bot-item-walk'
import { BotItemStepper, botItemStepArrow } from './BotItemStepper'
import { useBotItemChords, type BotItemStepOrigin } from './use-bot-item-chords'

const PENDING_NOTICE_DELAY_MS = 400

/** What the pane hands the item: the ref its comment box fills, the arrows for its tool row, and the
 *  call it makes once per mount when the item first shows. */
export type BotItemPaneSlots = {
  comment: React.RefObject<BotItemCommentBoxHandle | null>
  nav: React.ReactNode
  onShown: (item: BotItem) => void
  onLoading: () => (() => void) | undefined
}

export function BotItemPane({
  bot,
  uid,
  listed,
  walk,
  offline,
  onBack,
  named = false,
  backLabel
}: {
  bot: Bot
  uid: string
  /** The item's list row: its header shows from it while the item reads. */
  listed?: BotItem
  walk: BotItemWalkState
  offline: boolean
  onBack: () => void
  /** Opened from a group's list: the back row names whose item it is. */
  named?: boolean
  /** Where Back goes, when it is not the Home tab. */
  backLabel?: string
}): React.JSX.Element {
  // An item is entered on its page; Steps stays while the walk moves to another item.
  const [face, setFace] = useState<BotItemFace>('issue')
  const [diagram, setDiagram] = useState(true)
  const [maximized, setMaximized] = useState(false)
  return (
    <BotItemMaximized maximized={maximized}>
      <BotItemPaneFrame
        walk={walk}
        offline={offline}
        onBack={onBack}
        onEscape={maximized ? () => setMaximized(false) : undefined}
        owner={named ? bot : null}
        backLabel={backLabel}
        view={face}
        keys={takeBotItemStepsKey}
        controls={
          <BotItemFaceControls
            face={face}
            onFace={setFace}
            diagram={diagram}
            onDiagram={setDiagram}
            maximized={maximized}
            onMaximized={setMaximized}
          />
        }
      >
        {(slots) => (
          <BotItemView
            key={`${uid}:${face}`}
            bot={bot}
            uid={uid}
            listed={listed}
            takeFocus={canBotItemPaneTakeFocus}
            commentRef={slots.comment}
            nav={slots.nav}
            onShown={slots.onShown}
            onLoading={slots.onLoading}
            onGone={walk.markGone}
            lead={
              face === 'steps'
                ? (view) => <BotItemStepsView bot={bot} view={view} diagram={diagram} />
                : undefined
            }
          />
        )}
      </BotItemPaneFrame>
    </BotItemMaximized>
  )
}

/** The pane around an item: its keys, focus and back row. */
export function BotItemPaneFrame({
  walk,
  offline,
  onBack,
  owner = null,
  backLabel,
  onEscape,
  view,
  keys,
  controls,
  children
}: {
  walk: BotItemWalkState
  offline: boolean
  onBack: () => void
  /** Whose item it is, named after Back. */
  owner?: Bot | null
  backLabel?: string
  /** What Esc does in place of Back. */
  onEscape?: () => void
  /** Which view of the item is up: a change hands the pane the keyboard again. */
  view?: string
  /** The view's own keys, tried first. */
  keys?: (
    event: React.KeyboardEvent<HTMLElement>,
    stepItem: ((direction: 1 | -1) => void) | null
  ) => boolean
  /** At the end of the back row. */
  controls?: React.ReactNode
  children: (slots: BotItemPaneSlots) => React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const root = useRef<HTMLDivElement | null>(null)
  const comment = useRef<BotItemCommentBoxHandle | null>(null)
  const announcer = useRef<BotItemAnnouncerHandle | null>(null)
  const onLoading = useLatestHandler(() => announcer.current?.loading())
  // The committed item and place, read after a step's flush and by the item's first-show call.
  const shown = useRef({ uid: walk.uid, place: walk.place, opening: true })
  useLayoutEffect(() => {
    const now = shown.current
    // Leaving the opened item ends its (silent) opening, even if it never showed.
    shown.current = {
      uid: walk.uid,
      place: walk.place,
      opening: now.opening && now.uid === walk.uid
    }
  })
  const step = useLatestHandler((direction: 1 | -1, from: BotItemStepOrigin): void => {
    const place = shown.current.place
    if (offline || !place) {
      return
    }
    if (direction === 1 ? place.index === place.total : place.index === 1) {
      announcer.current?.say(
        direction === 1
          ? t('bots.items.view.lastItem', 'Last item')
          : t('bots.items.view.firstItem', 'First item')
      )
      return
    }
    if (walk.pending) {
      return
    }
    const before = shown.current.uid
    flushSync(() => walk.step(direction))
    if (shown.current.uid !== before) {
      focusAfterStep(root.current, comment.current, from)
    }
  })
  const onShown = useLatestHandler((item: BotItem): void => {
    const now = shown.current
    if (now.opening) {
      // The open itself, shown now or late: not announced.
      if (item.uid === now.uid) {
        shown.current = { ...now, opening: false }
      }
      return
    }
    if (item.uid === now.uid && now.place) {
      announcer.current?.say(
        t('bots.items.view.shown', 'Item {{index}} of {{total}}: {{title}}', {
          ...now.place,
          title: item.title
        })
      )
    }
  })
  const loading = useSlowPending(walk.pending)
  useBotItemChords(root, { back: onBack, step })
  // Open: focus here, so Esc works while the item reads; the item takes it once it shows.
  useEffect(() => {
    root.current?.focus({ preventScroll: true })
  }, [view])
  useEffect(() => {
    const pane = root.current
    return pane
      ? registerDictationInputOwner(pane, { focusInput: () => comment.current?.focus() })
      : undefined
  }, [])
  const nav = walk.place ? (
    <BotItemStepper
      pane={root}
      place={walk.place}
      loading={loading}
      offline={offline}
      canStep={walk.canStep}
      onStep={step}
    />
  ) : null
  return (
    <div
      ref={root}
      data-bot-item-pane=""
      tabIndex={-1}
      className="@container/item-pane flex min-h-0 flex-1 flex-col pt-2 outline-none"
      onKeyDown={(event) => {
        const stepItem = walk.place ? (direction: 1 | -1) => step(direction, null) : null
        if (!keys?.(event, stepItem)) {
          handleBotItemPaneKeyDown(event, root.current, comment.current, onEscape ?? onBack)
        }
      }}
    >
      <BotItemBackRow
        onBack={onBack}
        backLabel={backLabel ?? t('bots.items.tab', 'Home')}
        owner={owner}
      >
        {controls}
      </BotItemBackRow>
      {walk.failed ? <BotItemsReadFailed onRetry={walk.retry} closedPage /> : null}
      {/* min-w-0: a fieldset is never narrower than its content, so one long unwrapped line widened the item. */}
      <fieldset disabled={offline} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {children({ comment, nav, onShown, onLoading })}
      </fieldset>
      <BotItemAnnouncer ref={announcer} />
    </div>
  )
}

/** After a step that changed the item: focus the arrow or comment box it came from, else the pane. */
function focusAfterStep(
  pane: HTMLDivElement | null,
  comment: BotItemCommentBoxHandle | null,
  from: BotItemStepOrigin
): void {
  if (from === 'editor' && comment) {
    comment.focusEnd()
    return
  }
  const arrow = from === 'editor' || from === null ? null : botItemStepArrow(pane, from)
  if (arrow && !arrow.disabled) {
    arrow.focus()
    return
  }
  const active = document.activeElement
  // Only focus the step left on nothing; a control elsewhere keeps it.
  if (from !== null || active === null || active === document.body) {
    pane?.focus({ preventScroll: true })
  }
}

/** True once `pending` has lasted a moment: shorter reads show nothing, so nothing flickers. */
function useSlowPending(pending: boolean): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!pending) {
      return
    }
    const timer = window.setTimeout(() => setSlow(true), PENDING_NOTICE_DELAY_MS)
    return () => {
      window.clearTimeout(timer)
      setSlow(false)
    }
  }, [pending])
  return pending && slow
}

type BotItemAnnouncerHandle = { say: (text: string) => void; loading: () => () => void }

/** The pane's screen-reader line. A leaf, so speaking re-renders only it. */
function BotItemAnnouncer({ ref }: { ref: React.Ref<BotItemAnnouncerHandle> }): React.JSX.Element {
  const t = useTranslate()
  const [said, setSaid] = useState('')
  const cancelLoading = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelLoading.current?.(), [])
  useImperativeHandle(ref, () => ({
    // The same words again still change the text, so they're read again.
    say: (text) => {
      cancelLoading.current?.()
      setSaid((previous) => (previous === text ? `${text} ` : text))
    },
    loading: () => {
      cancelLoading.current?.()
      setSaid('')
      let announced = false
      const stop = (): void => {
        window.clearTimeout(timer)
        if (cancelLoading.current === stop) {
          cancelLoading.current = null
          if (announced) {
            setSaid('')
          }
        }
      }
      const timer = window.setTimeout(() => {
        if (cancelLoading.current === stop) {
          announced = true
          setSaid(t('bots.items.view.loading', 'Loading item…'))
        }
      }, PENDING_NOTICE_DELAY_MS)
      cancelLoading.current = stop
      return stop
    }
  }))
  return (
    <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
      {said}
    </span>
  )
}
