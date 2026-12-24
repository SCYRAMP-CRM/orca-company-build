// Every sentence the core speaks itself, never model wording. English in phase 1.
import type { VoiceActionRefusal, VoiceErrorCode } from '../contracts'

export const VOICE_LINES = {
  failedTurn: "Sorry, I couldn't answer that. Try again.",
  endingSoon: 'Voice mode will end soon unless you say something.',
  ending: 'Ending voice mode.',
  hearMyself: 'I can hear myself, so I will wait until I finish.',
  lostConnection: 'I lost the connection to Orca.',
  gettingReady: 'One moment, I am still getting ready.',
  noPreviousReply: 'There is no previous reply to continue with this bot.'
} as const

export const VOICE_RECEIPTS = {
  sent: 'Sent to the agent.',
  queued: 'Queued behind what it is doing.',
  unconfirmed: 'Sent, not confirmed yet.',
  allowed: 'Allowed.',
  denied: 'Denied.',
  answered: 'Answered.',
  stopped: 'Stopped the agent.'
} as const

export type VoiceReceipt = keyof typeof VOICE_RECEIPTS

/** Spoken when the brain could not relay a refusal itself (shared brief 3.4 rule 10). */
export const VOICE_REFUSAL_LINES: Record<VoiceActionRefusal, string> = {
  'not-user-turn': 'Only you can ask for that.',
  'turn-ended': 'That did not happen, because the reply was interrupted.',
  'user-still-speaking': 'That did not happen, because you were still speaking.',
  'confirm-first': 'Please confirm first. Should I go ahead?',
  'needs-screen': 'That has to be answered on screen.',
  'not-read-out': 'That was not answered, because I had not read the request out yet.',
  'request-changed': 'The request changed, I will read it again.',
  limit: 'That did not happen, because I can do only one of those per request.',
  invalid: 'That did not happen.',
  'chat-refused': 'The chat did not accept that.',
  unconfirmed: 'I am not sure that went through. Check the chat.'
}

/** Fixed reasons spoken when the session ends on a fatal failure (if speech still works). */
export function fatalLine(code: VoiceErrorCode): string {
  if (code === 'chat-unavailable') {
    return 'The chat is gone, so voice mode ended.'
  }
  if (code === 'mic-missing' || code === 'mic-denied' || code === 'mic-busy') {
    return 'I lost the microphone, so voice mode ended.'
  }
  return code === 'layer-auth'
    ? 'The voice layer could not sign in, so voice mode ended.'
    : 'Something went wrong, so voice mode ended.'
}

export const VOICE_READOUT = {
  approvalLeadIn: 'The agent asks for permission.',
  approvalTail: 'Say allow or deny.',
  approvalAllowTail: 'Say allow or review the request on screen.',
  approvalScreenOnlyTail: 'This one has to be answered on screen.',
  approvalScreenOnlyDenyTail: 'Say deny or review the request on screen.',
  questionLeadIn: 'The agent asks a question.',
  questionOptionsIntro: 'The options are:',
  questionTail: 'Say the option name or number.',
  questionFreeTextTail: 'Say your answer.',
  questionOtherTail: 'For a custom answer, say other followed by your answer.',
  questionScreenTail: 'This one has to be answered on screen.',
  asyncLeadIn: 'The agent asked you something.',
  asyncTail: 'Answer it whenever you like.',
  repeatApproval: 'Still waiting for permission.',
  repeatQuestion: 'The agent still waits for your answer.'
} as const
