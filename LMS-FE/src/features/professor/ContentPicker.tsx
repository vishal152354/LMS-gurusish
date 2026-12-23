import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ContentItem } from '@/types/api'

/** Content item -> the lessons ticked in it. Every lesson ticked means the whole item. */
export type Picks = Record<string, string[]>
const lessonsOf = (c: ContentItem) => (c.modules ?? []).map((m) => m.id)

/** What createEvent needs: lessons only for items where some were left out. */
export const moduleIdsOf = (content: ContentItem[], uploadIds: string[], picks: Picks) =>
  content.filter((c) => uploadIds.includes(c.upload_id)).flatMap((c) => {
    const ids = picks[c.upload_id]
    return ids && ids.length < lessonsOf(c).length ? ids : []
  })

/** Tick whole books, or just some of their lessons. */
export function ContentPicker({ content, value, picks, onChange }: { content: ContentItem[]; value: string[]; picks: Picks; onChange: (value: string[], picks: Picks) => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const tickedIn = (c: ContentItem) => (value.includes(c.upload_id) ? picks[c.upload_id] ?? lessonsOf(c) : [])
  const set = (c: ContentItem, ids: string[], on: boolean) =>
    onChange(on ? [...new Set([...value, c.upload_id])] : value.filter((x) => x !== c.upload_id), { ...picks, [c.upload_id]: ids })

  return (
    <div className="flex max-h-96 flex-col gap-1.5 overflow-y-auto rounded-lg border border-border bg-muted p-1.5" role="group" aria-label="Content to build the test from">
      {content.map((c) => {
        const on = value.includes(c.upload_id)
        const mods = c.modules ?? []
        const ticked = tickedIn(c)
        const some = on && mods.length > 0 && ticked.length < mods.length
        const expanded = open[c.upload_id] ?? content.length === 1
        return (
          <div key={c.upload_id} className={cn('rounded-md border', on ? 'border-accent/50 bg-accent-soft' : 'border-transparent bg-card')}>
            <div className="flex items-center">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-2.5 text-sm">
                <input type="checkbox" checked={on && !some} ref={(el) => { if (el) el.indeterminate = some }} onChange={() => set(c, lessonsOf(c), !on || some)}
                  className="size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]" />
                <span className="min-w-0 flex-1">
                  <span className={cn('block truncate', on && 'font-semibold')}>{c.display_name}</span>
                  {mods.length > 0 && <span className="block text-xs text-muted-foreground tabular">{!on ? `${mods.length} lessons` : some ? `${ticked.length} of ${mods.length} lessons` : 'Whole book'}</span>}
                </span>
              </label>
              {mods.length > 0 && (
                <button type="button" onClick={() => setOpen((o) => ({ ...o, [c.upload_id]: !expanded }))} aria-expanded={expanded} aria-label={`${expanded ? 'Hide' : 'Show'} the lessons of ${c.display_name}`}
                  className="mr-1 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-card-strong">
                  <ChevronDown className={cn('size-4 transition-transform', expanded && 'rotate-180')} />
                </button>
              )}
            </div>
            {expanded && mods.length > 0 && (
              <ul className="border-t border-border/70 py-1 pl-7 pr-2">
                {mods.map((m) => {
                  const picked = ticked.includes(m.id)
                  const next = picked ? ticked.filter((x) => x !== m.id) : [...ticked, m.id]
                  return (
                    <li key={m.id}>
                      <label className="flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 text-sm hover:bg-card-strong/60">
                        <input type="checkbox" checked={picked} onChange={() => set(c, next, next.length > 0)} className="size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]" />
                        <span className="w-16 shrink-0 text-xs text-muted-foreground">{m.label}</span>
                        <span className="min-w-0 flex-1 leading-snug">{m.title}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}
