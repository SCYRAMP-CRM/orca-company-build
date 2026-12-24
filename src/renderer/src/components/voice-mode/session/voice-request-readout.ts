// Shared brief 3.3: the core reads a request out itself, from a fixed template plus the bridge's
// summary (or the question's prompt and option labels), then what the user can say. No model.
import type { VoicePendingRequest } from '../contracts'
import { VOICE_READOUT } from './voice-spoken-lines'
import { sanitiseSpeech } from './speech-sanitiser'

type VoiceReadoutParts = { leadIn: string; summary: string; tail: string }

function approvalTail(
  request: Extract<VoicePendingRequest, { kind: 'approval' }>,
  voiceMayAllow: boolean
): string {
  if (request.voice.allow && voiceMayAllow) {
    return request.voice.deny ? VOICE_READOUT.approvalTail : VOICE_READOUT.approvalAllowTail
  }
  return request.voice.deny
    ? VOICE_READOUT.approvalScreenOnlyDenyTail
    : VOICE_READOUT.approvalScreenOnlyTail
}

function questionSummary(request: Extract<VoicePendingRequest, { kind: 'question' }>): string {
  return request.questions
    .map((question) => {
      const prompt = sanitiseSpeech(question.prompt)
      const labels = question.options.map((option) => sanitiseSpeech(option.label)).filter(Boolean)
      return labels.length > 0
        ? `${prompt} ${VOICE_READOUT.questionOptionsIntro} ${labels.join(', ')}.`
        : prompt
    })
    .join(' ')
}

function questionTail(request: Extract<VoicePendingRequest, { kind: 'question' }>): string {
  const anyOptions = request.questions.some((question) => question.options.length > 0)
  if (!anyOptions && !request.questions.some((question) => question.allowsOther)) {
    return VOICE_READOUT.questionScreenTail
  }
  const other = request.questions.some((question) => question.allowsOther)
  return anyOptions
    ? `${VOICE_READOUT.questionTail}${other ? ` ${VOICE_READOUT.questionOtherTail}` : ''}`
    : VOICE_READOUT.questionFreeTextTail
}

export function readoutParts(
  request: VoicePendingRequest,
  short: boolean,
  voiceMayAllow: boolean
): VoiceReadoutParts {
  switch (request.kind) {
    case 'approval':
      return {
        leadIn: short ? VOICE_READOUT.repeatApproval : VOICE_READOUT.approvalLeadIn,
        summary: sanitiseSpeech(request.summary),
        tail: approvalTail(request, voiceMayAllow)
      }
    case 'question':
      return {
        leadIn: short ? VOICE_READOUT.repeatQuestion : VOICE_READOUT.questionLeadIn,
        summary: questionSummary(request),
        tail:
          !voiceMayAllow || request.questions.length !== 1
            ? VOICE_READOUT.questionScreenTail
            : questionTail(request)
      }
    case 'async-question':
      return {
        leadIn: VOICE_READOUT.asyncLeadIn,
        summary: sanitiseSpeech(request.prompt),
        tail: short ? '' : VOICE_READOUT.asyncTail
      }
  }
}
