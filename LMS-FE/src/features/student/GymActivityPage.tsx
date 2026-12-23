import { useCallback, useEffect, useState } from 'react'
import { Clock, Dumbbell, ExternalLink, Mic, Music, RefreshCw, Target, CalendarClock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { GymSessionsTable, GymStat as Stat } from '@/features/gym/GymSessionsTable'
import { apiError } from '@/services/http'
import { studentApi, type GymActivity, type GymSummary } from '@/services/studentApi'
import { useAppSelector } from '@/store'
import { useMusicGymUrl } from './musicGym'

export default function GymActivityPage() {
  const student = useAppSelector((s) => s.auth.student)!
  const [data, setData] = useState<{ activities: GymActivity[]; summary: GymSummary } | null>(null)
  const [error, setError] = useState<string | null>(null)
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
            <a href={practiceUrl} target="_blank" rel="noopener"><Mic />Swarasthana Exercise<ExternalLink className="opacity-70" /></a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={studioUrl} target="_blank" rel="noopener"><Music />Varisai Studio<ExternalLink className="opacity-70" /></a>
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
            sub={`${s.voice_sessions} Swarasthana · ${s.studio_sessions} Varisai`} />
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
              Open the Swarasthana Exercise or Varisai Studio from here and practise. Each session you finish appears on this page.
            </p>
          </CardContent>
        </Card>
      )}

      {data && data.activities.length > 0 && (
        <GymSessionsTable activities={data.activities} className="mt-6" />
      )}
    </main>
  )
}

