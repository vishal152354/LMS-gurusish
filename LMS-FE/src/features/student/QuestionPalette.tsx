import { Flag } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'

type Status = 'answered' | 'marked' | 'marked-answered' | 'skipped' | 'new'

const STYLE: Record<Status, string> = {
  answered: 'border-success bg-success text-success-foreground',
  marked: 'border-warning bg-warning text-black/80',
  'marked-answered': 'border-warning bg-warning text-black/80',
  skipped: 'border-destructive/60 bg-destructive-soft text-destructive-text',
  new: 'border-border bg-muted text-muted-foreground',
}
const LABEL: Record<Status, string> = {
  answered: 'Answered',
  marked: 'Marked for review',
  'marked-answered': 'Answered and marked for review',
  skipped: 'Seen, not answered',
  new: 'Not seen yet',
}

/** Every question as a numbered button, coloured by its state; click one to go to it. */
export function QuestionPalette({ total, current, visited, marked, answered, onGo }: {
  total: number; current: number; visited: Set<number>; marked: Set<number>
  answered: (n: number) => boolean; onGo: (n: number) => void
}) {
  const status = (n: number): Status => {
    const a = answered(n)
    if (marked.has(n)) return a ? 'marked-answered' : 'marked'
    if (a) return 'answered'
    return visited.has(n) ? 'skipped' : 'new'
  }
  const count = (s: Status) => Array.from({ length: total }, (_, i) => status(i + 1)).filter((x) => x === s).length

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Questions</p>
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-10 lg:grid-cols-5" role="list" aria-label="Go to a question">
          {Array.from({ length: total }, (_, i) => i + 1).map((n) => {
            const s = status(n)
            return (
              <button key={n} type="button" role="listitem" onClick={() => onGo(n)}
                aria-label={`Question ${n}: ${LABEL[s]}`} aria-current={n === current ? 'step' : undefined}
                className={cn('relative flex h-9 items-center justify-center rounded-md border text-sm font-semibold tabular transition-transform hover:scale-105 cursor-pointer',
                  STYLE[s], n === current && 'ring-2 ring-accent ring-offset-2 ring-offset-background')}>
                {n}
                {s === 'marked-answered' && <span className="absolute -right-1 -top-1 size-2.5 rounded-full border border-background bg-success" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
        <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          {(['answered', 'skipped', 'marked', 'marked-answered', 'new'] as Status[]).map((s) => (
            <li key={s} className="flex items-center gap-2">
              <span className={cn('relative flex size-4 shrink-0 items-center justify-center rounded border', STYLE[s])}>
                {s === 'marked-answered' && <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-success" />}
                {(s === 'marked' || s === 'marked-answered') && <Flag className="size-2.5" />}
              </span>
              <span className="flex-1">{LABEL[s]}</span>
              <span className="tabular">{count(s)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

export function SummaryTile({ label, value, tone }: { label: string; value: number; tone: 'success' | 'destructive' | 'warning' | 'muted' }) {
  return (
    <div className={cn('rounded-lg border px-2 py-3',
      tone === 'success' && 'border-success/40 bg-success-soft text-success-text',
      tone === 'destructive' && 'border-destructive/40 bg-destructive-soft text-destructive-text',
      tone === 'warning' && 'border-warning/40 bg-warning-soft text-warning-text',
      tone === 'muted' && 'border-border bg-muted text-muted-foreground')}>
      <div className="text-2xl font-bold tabular">{value}</div>
      <div className="text-xs font-semibold">{label}</div>
    </div>
  )
}
