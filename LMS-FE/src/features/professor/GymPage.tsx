import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, Clock, Dumbbell, ExternalLink, Mic, Music, RefreshCw, Search, Target, Users } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { GymSessionsTable, GymStat, scoreTone } from '@/features/gym/GymSessionsTable'
import { env } from '@/lib/env'
import { cn } from '@/lib/utils'
import { apiError } from '@/services/http'
import { professorApi, type TeacherGym, type TeacherGymStudent } from '@/services/professorApi'
import type { GymActivity, GymSummary } from '@/services/studentApi'

type Sort = 'recent' | 'sessions' | 'score' | 'name'

const ago = (iso: string | null) => {
  if (!iso) return 'Never'
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 30 ? `${days} days ago`
    : new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

const time = (min: number) => (min >= 60 ? `${(min / 60).toFixed(1)} h` : `${Math.round(min)} min`)

export default function GymPage() {
  const [data, setData] = useState<TeacherGym | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('recent')
  const [open, setOpen] = useState<TeacherGymStudent | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try { setData(await professorApi.gym()) } catch (e) { setError(apiError(e)) }
  }, [])
  useEffect(() => { load() }, [load])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = (data?.students ?? []).filter((s) => !q || s.name.toLowerCase().includes(q) || s.roll_number.toLowerCase().includes(q))
    const by: Record<Sort, (a: TeacherGymStudent, b: TeacherGymStudent) => number> = {
      recent: (a, b) => (b.last_at ?? '').localeCompare(a.last_at ?? ''),
      sessions: (a, b) => b.sessions - a.sessions,
      score: (a, b) => (b.average_score ?? -1) - (a.average_score ?? -1),
      name: (a, b) => a.name.localeCompare(b.name),
    }
    return [...list].sort(by[sort])
  }, [data, query, sort])

  const s = data?.summary

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Gym activity"
        description="Music Gym practice by the students on your rosters. Practice isn’t marked; it shows who is practising and how they’re doing."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="accent" size="sm"><a href={`${env.musicPlatformUrl}/practice`} target="_blank" rel="noopener"><Mic />Swarasthana Exercise<ExternalLink className="opacity-70" /></a></Button>
            <Button asChild variant="accent" size="sm"><a href={`${env.musicPlatformUrl}/studio`} target="_blank" rel="noopener"><Music />Varisai Studio<ExternalLink className="opacity-70" /></a></Button>
            <Button variant="outline" size="sm" onClick={() => { setData(null); load() }}><RefreshCw />Refresh</Button>
          </div>
        }
      />

      {error && (
        <Card className="mt-6 border-destructive/40">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
            <p className="text-sm text-destructive-text">{error}</p>
            <Button size="sm" variant="outline" onClick={load}>Try again</Button>
          </CardContent>
        </Card>
      )}

      {!data && !error && <div className="mt-6 grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>}

      {s && (
        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <GymStat icon={<Users />} label="Practising this week" value={`${s.practising_this_week} of ${s.students}`} sub="Students with a session in the last 7 days" />
          <GymStat icon={<Dumbbell />} label="Sessions" value={String(s.sessions)} sub="All time" />
          <GymStat icon={<Clock />} label="Time practised" value={time(s.minutes)} sub="All students, all time" />
          <GymStat icon={<Target />} label="Average voice match" value={s.average_score == null ? '—' : `${s.average_score}%`} sub="Across students with scored sessions" />
        </div>
      )}

      {data && data.students.length === 0 && (
        <Card className="mt-6">
          <CardContent className="flex flex-col items-center gap-3 p-12 text-center">
            <Users className="size-8 text-subtle-foreground" />
            <h2 className="text-lg font-semibold">No students yet</h2>
            <p className="max-w-md text-sm text-muted-foreground">Students appear here once they’re on one of your rosters.</p>
          </CardContent>
        </Card>
      )}

      {data && data.students.length > 0 && (
        <Card className="mt-6">
          <CardContent className="p-0">
            <div className="flex flex-wrap items-center gap-3 border-b border-border p-3">
              <div className="relative min-w-56 flex-1">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle-foreground" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or roll number" className="pl-9" aria-label="Search students" />
              </div>
              <div className="flex flex-wrap gap-1" role="tablist" aria-label="Sort students">
                {([['recent', 'Most recent'], ['sessions', 'Most sessions'], ['score', 'Best match'], ['name', 'Name']] as const).map(([k, label]) => (
                  <button key={k} role="tab" aria-selected={sort === k} onClick={() => setSort(k)}
                    className={cn('rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                      sort === k ? 'bg-accent-soft text-accent' : 'text-muted-foreground hover:bg-muted')}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead className="text-right">Sessions</TableHead>
                  <TableHead className="text-right">This week</TableHead>
                  <TableHead className="text-right">Time</TableHead>
                  <TableHead className="text-right">Voice match</TableHead>
                  <TableHead className="text-right">Last practised</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((st) => (
                  <TableRow key={st.roll_number} className={cn(st.sessions > 0 && 'cursor-pointer')}
                    onClick={() => st.sessions > 0 && setOpen(st)}>
                    <TableCell>
                      {st.sessions > 0
                        ? <button className="text-left font-medium text-accent hover:underline" onClick={() => setOpen(st)}>{st.name}</button>
                        : <span className="font-medium">{st.name}</span>}
                      <div className="text-xs text-muted-foreground tabular">{st.roll_number}</div>
                    </TableCell>
                    <TableCell className="text-right tabular">{st.sessions || '—'}</TableCell>
                    <TableCell className="text-right tabular">{st.sessions_this_week || '—'}</TableCell>
                    <TableCell className="text-right tabular">{st.sessions ? time(st.minutes) : '—'}</TableCell>
                    <TableCell className="text-right tabular">
                      {st.average_score == null ? <span className="text-subtle-foreground">—</span>
                        : <span className={cn('font-semibold', scoreTone(st.average_score))}>{st.average_score}%</span>}
                    </TableCell>
                    <TableCell className={cn('whitespace-nowrap text-right', !st.last_at && 'text-subtle-foreground')}>{ago(st.last_at)}</TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No students match “{query}”.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <StudentGymDialog student={open} onClose={() => setOpen(null)} />
    </div>
  )
}

function StudentGymDialog({ student, onClose }: { student: TeacherGymStudent | null; onClose: () => void }) {
  const [data, setData] = useState<{ activities: GymActivity[]; summary: GymSummary } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!student) return
    let live = true
    setData(null); setError(null)
    professorApi.gymStudent(student.roll_number).then((d) => live && setData(d), (e) => live && setError(apiError(e)))
    return () => { live = false }
  }, [student])

  return (
    <Dialog open={!!student} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{student?.name}</DialogTitle>
          <DialogDescription>
            Roll number {student?.roll_number} · {data ? `${data.summary.sessions} sessions, ${time(data.summary.minutes)} practised` : 'Music Gym sessions'}
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive-text">{error}</p>}
        {!data && !error && <Skeleton className="h-48 rounded-xl" />}
        {data && (
          <div className="max-h-[60vh] overflow-y-auto">
            <GymSessionsTable activities={data.activities} />
          </div>
        )}
        {data && data.summary.last_at && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><CalendarClock className="size-3.5" />Last practised {ago(data.summary.last_at)}</p>
        )}
      </DialogContent>
    </Dialog>
  )
}
