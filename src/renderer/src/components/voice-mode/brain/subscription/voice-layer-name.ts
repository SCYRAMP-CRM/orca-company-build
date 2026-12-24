// The reserved, user-visible name of every auxiliary session a voice layer creates.
export const VOICE_LAYER_CHAT_NAME = 'Orca voice layer'

type NameFields = { conversationName?: string | null; conversationNameSource?: 'user' }

/** Whether a chat carries the reserved name as its user-set name. */
export function carriesVoiceLayerName(fields: NameFields | undefined): boolean {
  return (
    fields?.conversationNameSource === 'user' && fields.conversationName === VOICE_LAYER_CHAT_NAME
  )
}
