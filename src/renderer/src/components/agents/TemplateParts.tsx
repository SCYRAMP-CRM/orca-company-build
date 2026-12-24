import { useState } from 'react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { parseIdList } from './agents-model'
import { Field, textareaClass } from './AgentsUi'

export function PanelHeader({
  title,
  chips,
  people
}: {
  title: string
  chips?: React.ReactNode
  people?: { creator: string; owner: string }
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <header className="flex min-w-0 flex-col gap-1.5">
      <h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{title}</h2>
      <div className="flex flex-wrap items-center gap-1.5">{chips}</div>
      {people ? (
        <p className="text-xs text-muted-foreground" data-agents-people="">
          {t('agents.createdBy', 'Created by {{name}}', { name: people.creator })} ·{' '}
          {t('agents.owner', 'Owner {{name}}', { name: people.owner })}
        </p>
      ) : null}
    </header>
  )
}

export function Row({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </>
  )
}

export function EditorField({
  label,
  hint,
  value,
  onChange,
  disabled,
  rows,
  list
}: {
  label: string
  hint: string
  value: string
  onChange: (value: string) => void
  disabled: boolean
  rows: number
  list?: boolean
}): React.JSX.Element {
  // A list field keeps its own text while typing, so a trailing comma or newline is not eaten.
  const [listText, setListText] = useState(value)
  const text = list && parseIdList(listText).join('\n') === value ? listText : value
  return (
    <Field label={label} hint={hint} htmlFor={`agents-field-${label}`}>
      <textarea
        id={`agents-field-${label}`}
        className={cn(textareaClass, 'font-mono text-[13px]')}
        rows={rows}
        value={text}
        disabled={disabled}
        spellCheck={!list}
        onChange={(event) => {
          if (list) {
            setListText(event.target.value)
          }
          onChange(event.target.value)
        }}
      />
    </Field>
  )
}
