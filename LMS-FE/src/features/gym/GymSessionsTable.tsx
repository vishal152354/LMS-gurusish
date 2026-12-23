import { useMemo, useState, type ReactNode } from 'react'
import { Mic, Music } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import type { GymActivity } from '@/services/studentApi'

type Filter = 'all' | 'voice' | 'studio'

export const gymWhen = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

const duration = (sec: number) => (sec < 60 ? `${Math.round(sec)} s` : `${Math.floor(sec / 60)} min ${Math.round(sec % 60)} s`)

/** Colour for a voice-match score: green from 75, amber from 50, red below. */
export const scoreTone = (score: number) => (score >= 75 ? 'text-success-text' : score >= 50 ? 'text-warning-text' : 'text-destructive-text')

/** Music Gym sessions, newest first, with an All / Swarasthana Exercise / Varisai Studio filter. */
export function GymSessionsTable({ activities, className }: { activities: GymActivity[]; className?: string }) {
  const [filter, setFilter] = useState<Filter>('all')
  const rows = useMemo(() => activities.filter((a) => filter === 'all' || a.kind === filter), [activities, filter])
  return (
    <Card className={className}>
      <CardContent className="p-0">
        <div className="flex flex-wrap gap-1 border-b border-border p-3" role="tablist" aria-label="Filter sessions">
          {([['all', 'All'], ['voice', 'Swarasthana Exercise'], ['studio', 'Varisai Studio']] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
              className={cn('rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                filter === k ? 'bg-accent-soft text-accent' : 'text-muted-foreground hover:bg-muted')}>
              {label}
            </button>
          ))}
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Activity</TableHead>
              <TableHead>Raga</TableHead>
              <TableHead className="text-right">Tempo</TableHead>
              <TableHead className="text-right">Time</TableHead>
              <TableHead className="text-right">Voice match</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground tabular">{gymWhen(a.at)}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Badge variant={a.kind === 'voice' ? 'accent' : 'default'}>
                      {a.kind === 'voice' ? <Mic className="size-3" /> : <Music className="size-3" />}{a.kind === 'voice' ? 'Swarasthana' : 'Varisai'}
                    </Badge>
                    <span className="font-medium">{a.kind === 'voice' ? 'Swarasthana Exercise' : a.title}</span>
                  </div>
                </TableCell>
                <TableCell>{a.raga || '—'}</TableCell>
                <TableCell className="text-right tabular">{a.bpm ? `${Math.round(a.bpm)} BPM` : '—'}</TableCell>
                <TableCell className="text-right tabular">{duration(a.duration_sec)}</TableCell>
                <TableCell className="text-right tabular">
                  {a.score == null ? <span className="text-subtle-foreground">Not scored</span>
                    : <span className={cn('font-semibold', scoreTone(a.score))}>{a.score}%</span>}
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No sessions of this kind yet.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

export function GymStat({ icon, label, value, sub }: { icon: ReactNode; label: string; value: string; sub?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground [&_svg]:size-3.5">{icon}{label}</div>
        <div className="mt-1.5 font-display text-2xl font-semibold tabular">{value}</div>
        {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  )
}
