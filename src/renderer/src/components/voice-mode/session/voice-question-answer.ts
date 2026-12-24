import type { VoiceAction, VoicePendingRequest } from '../contracts'

const ordinals = ['first', 'second', 'third', 'fourth', 'fifth']
const numbers = ['one', 'two', 'three', 'four', 'five']

function normalized(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!]+$/, '')
}

// A model may map a spoken choice to an id only if the user's words identify it unambiguously.
export function matchesSpokenAnswer(
  request: Extract<VoicePendingRequest, { kind: 'question' }>,
  action: Extract<VoiceAction, { type: 'answer_question' }>,
  text: string
): boolean {
  const [question] = request.questions
  const [answer] = action.answers
  if (
    request.questions.length !== 1 ||
    action.answers.length !== 1 ||
    !question ||
    !answer ||
    answer.questionId !== question.questionId
  ) {
    return false
  }
  const spoken = normalized(text)
  if (!spoken || /[?？]/.test(spoken)) {
    return false
  }
  if (answer.other !== undefined) {
    // The action gate submits only the user's verbatim text.
    return (
      question.allowsOther &&
      answer.optionIds.length === 0 &&
      text.length <= 2_000 &&
      (question.options.length === 0 || /^other[, ]+\S/.test(spoken))
    )
  }
  if (answer.optionIds.length !== 1) {
    return false
  }
  const matches = question.options.filter((option, index) => {
    const label = normalized(option.label)
    return (
      (label !== '' && [label, `choose ${label}`, `select ${label}`].includes(spoken)) ||
      spoken === `option ${index + 1}` ||
      (index < numbers.length &&
        (spoken === `option ${numbers[index]}` ||
          spoken === `the ${ordinals[index]} one` ||
          spoken === ordinals[index]))
    )
  })
  return matches.length === 1 && matches[0]?.optionId === answer.optionIds[0]
}
