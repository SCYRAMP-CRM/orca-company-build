import { defineFixture } from '../../../component-fixtures/component-fixture'
import { structuredAgentSessionDraftScopeKey } from '../../native-chat/drafts/native-chat-draft-scope'
import type { VoiceHint, VoiceSessionSnapshot } from '../contracts'
import {
  STAND_IN_VOICE_CHAT,
  VoiceModeStandInScope,
  standInLiveSnapshot,
  type VoiceModeStandInOptions,
  type VoiceModeStandIns
} from './dev-stand-ins/VoiceModeStandInScope'
import { VoiceModeHost } from './VoiceModeHost'

// Dev-only: the live pill over a chat's composer, in every phase and with every hint.
type Where = 'composer' | 'prompt-card' | 'elsewhere'

const ASKED = 'Can you check why the login page sends me back to the dashboard after I sign in?'
const ANSWER =
  'The redirect drops the return address when the session refreshes. I asked the agent to keep it and it is working on that now.'

function Stage({ where, height }: { where: Where; height: number }) {
  if (where === 'elsewhere') {
    return <div className="h-12 w-full" />
  }
  return (
    <div
      data-structured-agent-session-overlay-tab-id={STAND_IN_VOICE_CHAT.tabId}
      className="relative flex w-full flex-col overflow-hidden bg-background [container-type:size]"
      style={{ height }}
    >
      <div className="flex h-8 shrink-0 items-center border-b border-border px-3 text-xs">
        Fix the login redirect
      </div>
      <div data-voice-mode-slot={STAND_IN_VOICE_CHAT.tabId} className="min-w-0 shrink-0" />
      <div
        data-fixture-messages=""
        className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-3 py-2 text-sm"
      >
        <p>Can you check the login redirect?</p>
        <p className="mt-3">I am checking where the return address gets lost.</p>
        <p className="mt-3">The last visible chat line must remain readable.</p>
      </div>
      {where === 'composer' ? (
        <div
          data-native-chat-composer-scope={structuredAgentSessionDraftScopeKey(
            STAND_IN_VOICE_CHAT.sessionId
          )}
          className="m-2 shrink-0 rounded-xl border border-border bg-card p-2"
        >
          <textarea
            aria-label="Message"
            defaultValue={'Draft first line\nDraft second line\nDraft third line'}
            className="h-16 w-full resize-none bg-transparent text-sm"
          />
          <button
            type="button"
            aria-label="Send message"
            className="block h-8 rounded-md px-2 text-xs"
          >
            Send
          </button>
        </div>
      ) : (
        <div
          data-native-chat-dock
          className="m-2 h-20 shrink-0 rounded-xl border border-border bg-card"
        />
      )}
    </div>
  )
}

function pill(
  snapshot: Partial<VoiceSessionSnapshot>,
  {
    width = 520,
    height = 448,
    where = 'composer',
    act,
    press,
    expandCaption = false,
    switchChat = false,
    ...options
  }: VoiceModeStandInOptions & {
    width?: number
    height?: number
    where?: Where
    act?: (standIns: VoiceModeStandIns) => void
    /** A key pressed in the page once the pill shows; the shot proves what it did. */
    press?: string
    expandCaption?: boolean
    switchChat?: boolean
  } = {}
) {
  return defineFixture({
    width,
    render: () => (
      <VoiceModeStandInScope
        options={{ level: 0.55, ...options, snapshot: standInLiveSnapshot(snapshot) }}
        act={act}
      >
        <Stage where={where} height={height} />
        <VoiceModeHost />
      </VoiceModeStandInScope>
    ),
    // The pill floats at the window's bottom centre when its chat is not on screen.
    interact: async (frame) => {
      if (where === 'elsewhere') {
        frame.style.minHeight = `${window.innerHeight}px`
        frame.style.minWidth = `${window.innerWidth}px`
      }
      if (press) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: press, bubbles: true }))
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      if (expandCaption) {
        frame.querySelector('details')?.setAttribute('open', '')
      }
      const messages = frame.querySelector<HTMLElement>('[data-fixture-messages]')
      if (messages) {
        messages.scrollTop = messages.scrollHeight
      }
      if (switchChat) {
        const input = frame.querySelector<HTMLTextAreaElement>('textarea')
        input?.focus()
        input?.setSelectionRange(18, 18)
        const oldSlot = frame.querySelector<HTMLElement>('[data-voice-mode-slot]')
        const nextSlot = document.createElement('div')
        nextSlot.dataset.voiceModeSlot = 'other-chat-tab'
        nextSlot.className = 'shrink-0'
        oldSlot?.replaceWith(nextSlot)
        const header = frame.querySelector<HTMLElement>(
          '[data-structured-agent-session-overlay-tab-id] > div:first-child'
        )
        if (header) {
          header.textContent = 'Other chat'
        }
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
  })
}

export const starting = pill({ phase: 'starting' })
export const listening = pill({ phase: 'listening' })
export const hearing = pill({ phase: 'hearing', userCaption: 'Can you check why the login' })
export const hearingBeforeWords = pill({ phase: 'hearing' })
export const thinking = pill({ phase: 'thinking', userCaption: ASKED, userCaptionFinal: true })
export const speaking = pill({ phase: 'speaking', assistantCaption: ANSWER })
export const speakingButtonInterrupt = pill({
  phase: 'speaking',
  assistantCaption: ANSWER,
  interruptBy: 'button'
})
export const thinkingButtonInterrupt = pill({
  phase: 'thinking',
  userCaption: ASKED,
  userCaptionFinal: true,
  interruptBy: 'button',
  agentWork: 'working'
})
// Escape and Space while speaking interrupt: the stand-in then listens, so the shot reads Listening.
export const escapeWhileSpeaking = pill(
  { phase: 'speaking', assistantCaption: ANSWER },
  { press: 'Escape' }
)
export const spaceWhileSpeaking = pill(
  { phase: 'speaking', assistantCaption: ANSWER },
  { press: ' ' }
)
export const muted = pill({ phase: 'listening', muted: true })
export const testInput = pill({ phase: 'listening', testInput: true })
export const agentWorking = pill({ phase: 'listening', agentWork: 'working' })
export const agentNeedsApproval = pill({ phase: 'speaking', agentWork: 'needs-approval' })
export const agentAsked = pill({ phase: 'listening', agentWork: 'needs-answer' })
export const notice = pill({ phase: 'listening', notice: { code: 'layer-failed' } })

function hint(value: VoiceHint) {
  return pill({ phase: value === 'allow-microphone' ? 'starting' : 'listening', hint: value })
}
export const hintAllowMicrophone = hint('allow-microphone')
export const hintGettingReady = hint('getting-ready')
export const hintNotHeard = hint('not-heard')
export const hintPausedForDictation = hint('paused-for-dictation')
export const hintReconnecting = hint('reconnecting')
export const hintEndingSoon = hint('ending-soon')

// Phase error: the host shows the message and calls stop(), which keeps the error.
export const error = pill({
  phase: 'error',
  error: { code: 'mic-denied' },
  lastEndReason: 'error'
})
export const ended = pill({ phase: 'listening' }, { act: ({ controller }) => controller.stop() })
export const moved = pill(
  { phase: 'listening' },
  {
    act: ({ controller }) => {
      controller.update({ lastEndReason: 'moved' })
      controller.stop()
    }
  }
)
export const approvalCard = pill(
  { phase: 'speaking', assistantCaption: 'It wants to run the release script.' },
  { where: 'prompt-card' }
)
export const chatNotOnScreen = pill(
  { phase: 'listening', agentWork: 'working' },
  { where: 'elsewhere', width: 520 }
)
export const narrow320 = pill(
  {
    phase: 'speaking',
    assistantCaption: ANSWER,
    interruptBy: 'button',
    agentWork: 'working',
    testInput: true
  },
  { width: 320 }
)
export const narrow320Hint = pill(
  { phase: 'listening', hint: 'paused-for-dictation', agentWork: 'needs-approval' },
  { width: 320 }
)
export const reducedHeightLongCaption = pill(
  { phase: 'speaking', assistantCaption: ANSWER.repeat(8), interruptBy: 'button' },
  { width: 320, height: 320, expandCaption: true }
)
export const switchedChatKeepsDraft = pill(
  { phase: 'speaking', assistantCaption: ANSWER, chatTitle: 'Fix the login redirect' },
  { width: 320, height: 320, switchChat: true }
)
export const transferredChat = pill(
  { phase: 'speaking', assistantCaption: ANSWER },
  {
    width: 320,
    height: 320,
    switchChat: true,
    act: ({ controller }) =>
      controller.update({
        chat: {
          ...STAND_IN_VOICE_CHAT,
          tabId: 'other-chat-tab',
          sessionId: 'other-session',
          agent: 'codex'
        },
        chatTitle: 'New bot chat'
      })
  }
)
// The chat's name stays on its own line however long it is and whatever the state.
const LONG_TITLE = 'Find out why the login page sends people back to the dashboard after sign-in'
export const longTitleNarrow320 = pill(
  { phase: 'thinking', userCaption: ASKED, userCaptionFinal: true, chatTitle: LONG_TITLE },
  { width: 320 }
)
export const longTitleNotOnScreen = pill(
  { phase: 'speaking', assistantCaption: ANSWER, chatTitle: LONG_TITLE },
  { where: 'elsewhere' }
)
