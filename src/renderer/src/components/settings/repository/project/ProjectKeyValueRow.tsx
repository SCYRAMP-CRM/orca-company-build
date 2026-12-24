import type React from 'react'
import { cn } from '@/lib/class-names'

type FloorKeyValueRowProps = {
  label: React.ReactNode
  value: React.ReactNode
  actions?: React.ReactNode
  below?: React.ReactNode
  className?: string
}

/** Flat settings row with a shared w-56 key column so Variables, Secrets, and Providers align. */
export function FloorKeyValueRow({
  label,
  value,
  actions,
  below,
  className
}: FloorKeyValueRowProps): React.JSX.Element {
  return (
    <div data-settings-row="" className={cn('py-[9px]', className)}>
      <div className="flex min-h-[26px] items-center gap-4">
        <div className="w-36 shrink-0 sm:w-56">{label}</div>
        <div className="min-w-0 flex-1">{value}</div>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {below ? <div className="mt-1.5">{below}</div> : null}
    </div>
  )
}
