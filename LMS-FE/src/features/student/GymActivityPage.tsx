import { useCallback, useEffect, useMemo, useState } from 'react'
import { Clock, Dumbbell, ExternalLink, Mic, Music, RefreshCw, Target, CalendarClock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { apiError } from '@/services/http'
import { studentApi, type GymActivity, type GymSummary } from '@/services/studentApi'
import { useAppSelector } from '@/store'
import { useMusicGymUrl } from './musicGym'

type Filter = 'all' | 'voice' | 'studio'

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

const minutes = (sec: number) => (sec < 60 ? `${Math.round(sec)} s` : `${Math.floor(sec / 60)} min ${Math.round(sec % 60)} s`)

export default function GymActivityPage() {
  const student = useAppSelector((s) => s.auth.student)!
  const [data, setData] = useState<{ activities: GymActivity[]; summary: GymSummary } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const practiceUrl = useMusicGymUrl(student.roll, '/practice')
  const studioUrl = useMusicGymUrl(student.roll, '/studio')

  const load = useCallback(async () => {
    setError(null)
    try { setData(await studentApi.gymActivity(student.roll)) } catch (e) { setError(apiError(e)) }
  }, [student.roll])

  useEffect(() => { load() }, [load])
  // practice is reported while the student is on the music platform: refresh when they come back
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onFocus)
    return () => document.removeEventListener('visibilitychange', onFocus)
  }, [load])

  const rows = useMemo(() => (data?.activities ?? []).filter((a) => filter === 'all' || a.kind === filter), [data, filter])
  const s = data?.summary

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">Music Gym</p>
          <h1 className="mt-1 font-display text-3xl font-semibold">Gym activity</h1>
          <p className="mt-1 text-sm text-muted-foreground">Everything you practise in the Music Gym. Practice isn’t marked.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="accent" size="sm">
            <a href={practiceUrl} target="_blank" rel="noopener"><Mic />Voice Practice<ExternalLink className="opacity-70" /></a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={studioUrl} target="_blank" rel="noopener"><Music />Lesson Studio<ExternalLink className="opacity-70" /></a>
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setData(null); load() }}><RefreshCw />Refresh</Button>
        </div>
      </div>

      {error && (
        <Card className="mt-8 border-destructive/40">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
            <p className="text-sm text-destructive-text">{error}</p>
            <Button size="sm" variant="outline" onClick={load}>Try again</Button>
          </CardContent>
        </Card>
      )}

      {!data && !error && (
        <div className="mt-8 grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
      )}

      {s && (
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat icon={<Dumbbell />} label="Sessions" value={String(s.sessions)}
            sub={`${s.voice_sessions} voice · ${s.studio_sessions} lesson`} />
          <Stat icon={<Clock />} label="Time practised" value={s.minutes >= 60 ? `${(s.minutes / 60).toFixed(1)} h` : `${Math.round(s.minutes)} min`} />
          <Stat icon={<Target />} label="Average voice match" value={s.average_score == null ? '—' : `${s.average_score}%`}
            sub={s.average_score == null ? 'Sing with the microphone on' : 'Across scored sessions'} />
          <Stat icon={<CalendarClock />} label="Last practised" value={s.last_at ? new Date(s.last_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '—'} />
        </div>
      )}

      {data && data.activities.length === 0 && (
        <Card className="mt-6">
          <CardContent className="flex flex-col items-center gap-3 p-12 text-center">
            <Dumbbell className="size-8 text-subtle-foreground" />
            <h2 className="text-lg font-semibold">No gym activity yet</h2>
            <p className="max-w-md text-sm text-muted-foreground">
              Open Voice Practice or Lesson Studio from here and practise. Each session you finish appears on this page.
            </p>
          </CardContent>
        </Card>
      )}

      {data && data.activities.length > 0 && (
        <Card className="mt-6">
          <CardContent className="p-0">
            <div className="flex flex-wrap gap-1 border-b border-border p-3" role="tablist" aria-label="Filter sessions">
              {([['all', 'All'], ['voice', 'Voice Practice'], ['studio', 'Lesson Studio']] as const).map(([k, label]) => (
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
                    <TableCell className="whitespace-nowrap text-muted-foreground tabular">{when(a.at)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Badge variant={a.kind === 'voice' ? 'accent' : 'default'}>{a.kind === 'voice' ? <Mic className="size-3" /> : <Music className="size-3" />}{a.kind === 'voice' ? 'Voice' : 'Lesson'}</Badge>
                        <span className="font-medium">{a.title}</span>
                      </div>
                    </TableCell>
                    <TableCell>{a.raga || '—'}</TableCell>
                    <TableCell className="text-right tabular">{a.bpm ? `${Math.round(a.bpm)} BPM` : '—'}</TableCell>
                    <TableCell className="text-right tabular">{minutes(a.duration_sec)}</TableCell>
                    <TableCell className="text-right tabular">
                      {a.score == null ? <span className="text-subtle-foreground">Not scored</span> : (
                        <span className={cn('font-semibold', a.score >= 75 ? 'text-success-text' : a.score >= 50 ? 'text-warning-text' : 'text-destructive-text')}>
                          {a.score}%
                        </span>
                      )}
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
      )}
    </main>
  )
}

function Stat({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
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
