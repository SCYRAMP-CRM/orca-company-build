// The small gray label naming whose bot made an issue, or whose decision it waits on. No taller than
// the line it sits on (an inset ring, not a border), so a list's row heights stay as they are.
export function IssueLabel({ text }: { text: string }): React.JSX.Element {
  return (
    <span
      data-issue-label=""
      title={text}
      className="min-w-0 truncate rounded bg-muted px-1 text-xs leading-4 text-muted-foreground ring-1 ring-inset ring-border"
    >
      {text}
    </span>
  )
}
