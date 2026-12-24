import { useEffect, useMemo, useState } from 'react'
import type { AgentTemplateContent } from '../../../../shared/agents/agents-contract'
import { contentEquals } from './agents-model'

type Creation = { requestKey: string; engine: string }
type Draft = { name: string; content: AgentTemplateContent; note: string; creation?: Creation }

const DRAFT_PREFIX = 'orca-agents-draft:'

export function isTemplateMemory(value: unknown): value is AgentTemplateContent['memory'] {
  return value === 'none' || value === 'own' || value === 'shared-floor'
}

function isDraftContent(value: unknown): value is AgentTemplateContent {
  return (
    !!value &&
    typeof value === 'object' &&
    'instructions' in value &&
    typeof value.instructions === 'string' &&
    'context' in value &&
    typeof value.context === 'string' &&
    'memory' in value &&
    isTemplateMemory(value.memory) &&
    'skills' in value &&
    Array.isArray(value.skills) &&
    value.skills.every((item) => typeof item === 'string') &&
    'tools' in value &&
    Array.isArray(value.tools) &&
    value.tools.every((item) => typeof item === 'string')
  )
}

function readDraft(key: string): Draft | null {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_PREFIX + key)
    const value: unknown = raw ? JSON.parse(raw) : null
    if (
      !value ||
      typeof value !== 'object' ||
      !('name' in value) ||
      typeof value.name !== 'string' ||
      !('note' in value) ||
      typeof value.note !== 'string' ||
      !('content' in value) ||
      !isDraftContent(value.content)
    ) {
      return null
    }
    const creation = 'creation' in value ? value.creation : null
    return {
      name: value.name,
      note: value.note,
      content: value.content,
      ...(creation &&
      typeof creation === 'object' &&
      'requestKey' in creation &&
      typeof creation.requestKey === 'string' &&
      creation.requestKey &&
      'engine' in creation &&
      (creation.engine === 'claude' || creation.engine === 'codex')
        ? { creation: { requestKey: creation.requestKey, engine: creation.engine } }
        : {})
    }
  } catch {
    return null
  }
}
function writeDraft(key: string, value: Draft | null): void {
  try {
    if (value) {
      window.sessionStorage.setItem(DRAFT_PREFIX + key, JSON.stringify(value))
    } else {
      window.sessionStorage.removeItem(DRAFT_PREFIX + key)
    }
  } catch {
    // Drafts are a convenience; a blocked store only loses the draft on reload.
  }
}

/** Editable copy of the template text; kept per person and template so a reload or a tab switch keeps it. */
export function useTemplateDraft(
  key: string,
  base: AgentTemplateContent,
  baseName: string,
  baseVersion: number
): {
  name: string
  content: AgentTemplateContent
  note: string
  setName: (name: string) => void
  setContent: (patch: Partial<AgentTemplateContent>) => void
  setNote: (note: string) => void
  dirty: boolean
  creation: Creation | undefined
  saveCreation: (creation: Creation | undefined) => void
  discard: () => void
} {
  const stored = useMemo(() => readDraft(key), [key])
  const [name, setName] = useState(stored?.name ?? baseName)
  const [content, setFull] = useState<AgentTemplateContent>(stored?.content ?? base)
  const [creation, setCreation] = useState(stored?.creation)
  const [note, setNote] = useState(stored?.note ?? '')
  const dirty = name !== baseName || !contentEquals(content, base) || note !== ''
  // A new current version (this person's save, or someone else's) becomes the base the draft is compared with.
  const [seenVersion, setSeenVersion] = useState(baseVersion)
  if (seenVersion !== baseVersion) {
    setSeenVersion(baseVersion)
    setName(baseName)
    setFull(base)
    setNote('')
  }
  useEffect(() => {
    writeDraft(key, dirty ? { name, content, note, creation } : null)
  }, [key, dirty, name, content, note, creation])
  return {
    name,
    content,
    note,
    setName,
    setContent: (patch) => setFull((c) => ({ ...c, ...patch })),
    setNote,
    dirty,
    creation,
    saveCreation: (next) => {
      // Checkpoint the exact draft and key together before either RPC can complete.
      writeDraft(key, { name, content, note, creation: next })
      setCreation(next)
    },
    discard: () => {
      setCreation(undefined)
      setName(baseName)
      setFull(base)
      setNote('')
      writeDraft(key, null)
    }
  }
}
