import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Award, BookOpen, Camera, CameraOff, CheckCircle2, Disc3, Dumbbell, ExternalLink, Headphones, Mic, Clock, FileText, GraduationCap, Maximize, Music, RefreshCw, ShieldAlert, Trophy } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useTour } from '@/features/guide/guideContext'
import { env } from '@/lib/env'
import { durationText } from '@/lib/utils'
import { voiceAppName } from '@/components/VoiceResultDetails'
import { apiError } from '@/services/http'
import { studentApi } from '@/services/studentApi'
import { useAppSelector } from '@/store'
import type { StudentTest } from '@/types/api'
import { useMusicGymUrl } from './musicGym'

export default function TestsPage() {
  const student = useAppSelector((s) => s.auth.student)!
  const navigate = useNavigate()
  const [tests, setTests] = useState<StudentTest[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<StudentTest | null>(null)
  useTour('student-tests', tests !== null)

  const load = useCallback(async () => {
    setError(null)
    try { setTests(await studentApi.myTests(student.roll)) } catch (e) { setError(apiError(e)) }
  }, [student.roll])

  useEffect(() => { load() }, [load])

  const [opening, setOpening] = useState(false)

  /** Voice assessment: get a one-time link, then go to the Gurusish Music Platform to sing. */
  async function startVoice(t: StudentTest) {
    setOpening(true)
    try {
      const { token } = await studentApi.voiceStart(t.event_id, student.roll)
      const api = env.apiBaseUrl || window.location.origin          // dev: the Vite proxy serves the API
      const back = `${window.location.origin}${import.meta.env.BASE_URL}student`
      const url = `${env.musicPlatformUrl}/${t.voice?.app === 'varisai' ? 'studio' : 'practice'}?pariksha=${encodeURIComponent(token)}` +
        `&api=${encodeURIComponent(api)}&back=${encodeURIComponent(back)}`
      window.location.assign(url)
    } catch (e) {
      toast.error('Could not start the voice assessment', { description: apiError(e) })
      setOpening(false)
    }
  }

  const pending = tests?.filter((t) => !t.attempted) ?? []
  const done = tests?.filter((t) => t.attempted) ?? []

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">Hello, {student.name.split(' ')[0]}</p>
          <h1 className="mt-1 font-display text-3xl font-semibold">My tests</h1>
        </div>
        <Button variant="outline" size="sm" onClick={() => { setTests(null); load() }} data-tour="tests-refresh"><RefreshCw />Refresh</Button>
      </div>

      {error && (
        <Card className="mt-8 border-destructive/40">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
            <p className="text-sm text-destructive-text">{error}</p>
            <Button size="sm" variant="outline" onClick={load}>Try again</Button>
          </CardContent>
        </Card>
      )}

      <MusicGymCard roll={student.roll} />

      {!tests && !error && (
        <div className="mt-8 grid gap-4 sm:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-44 rounded-xl" />)}</div>
      )}

      {tests && tests.length === 0 && (
        <Card className="mt-8">
          <CardContent className="flex flex-col items-center gap-3 p-12 text-center">
            <FileText className="size-8 text-subtle-foreground" />
            <h2 className="text-lg font-semibold">No tests assigned yet</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Tests appear here once your teacher adds {student.roll.startsWith('LMS-') ? 'your LMS email or roll number' : 'roll number'} <span className="font-semibold text-foreground tabular">{student.roll}</span> to an event roster.
            </p>
            <Button asChild variant="outline" size="sm"><Link to="/student/prep"><BookOpen />Study while you wait</Link></Button>
          </CardContent>
        </Card>
      )}

      {pending.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">To do</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {pending.map((t, i) => (
              <div key={t.event_id} data-tour={i === 0 ? 'test-card' : undefined}>
                <TestCard test={t} onStart={() => setConfirm(t)} />
              </div>
            ))}
          </div>
        </section>
      )}

      {done.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Completed</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {done.map((t) => <TestCard key={t.event_id} test={t} />)}
          </div>
        </section>
      )}

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start “{confirm?.title}”?</DialogTitle>
            <DialogDescription>{confirm?.mode === 'voice' ? `Voice assessment · ${voiceAppName(confirm.voice)} · scored out of 100` : confirm?.mode === 'song' ? 'Song recording · scored out of 100' : `${confirm?.num_questions} questions · ${confirm?.max_marks} marks`}</DialogDescription>
          </DialogHeader>
          {confirm?.mode === 'song' ? (
            <ul className="flex flex-col gap-3 text-sm">
              {confirm.song?.song && <li className="flex gap-3"><Music className="mt-0.5 size-4 shrink-0 text-accent" /><span>Sing <strong>{confirm.song.song}</strong>.</span></li>}
              <CameraNote on={confirm.song?.video ?? true} saved={!!confirm.song?.video} />
              <li className="flex gap-3"><Headphones className="mt-0.5 size-4 shrink-0 text-accent" /><span>Sing without music playing from a speaker. It can interfere with your score.</span></li>
              <li className="flex gap-3"><Clock className="mt-0.5 size-4 shrink-0 text-accent" /><span>{confirm.song?.duration_s
                ? <>You record for <strong>{durationText(confirm.song.duration_s)}</strong>, set by your teacher. It stops and submits by itself, and you get <strong>one recording</strong>.</>
                : <>Sing for at least 15 seconds (up to 10 minutes). Pressing <strong>Stop</strong> submits it: you get <strong>one recording</strong>.</>}</span></li>
            </ul>
          ) : confirm?.mode === 'voice' ? (
            <ul className="flex flex-col gap-3 text-sm">
              <li className="flex gap-3"><Mic className="mt-0.5 size-4 shrink-0 text-accent" /><span><strong>You must record yourself singing.</strong> {confirm.voice?.app === 'varisai' ? <>You sing <strong>{confirm.voice.lesson_name}</strong> in Varisai Studio while the lesson plays.</> : 'The recorder opens in the Swarasthana Exercise.'}{!!confirm.voice?.student_can_change?.length && ' You can change the settings marked green; the red ones are locked.'}</span></li>
              <CameraNote on={!!confirm.voice?.video} saved />
              <li className="flex gap-3"><Headphones className="mt-0.5 size-4 shrink-0 text-accent" /><span>Use <strong>headphones</strong>, so the flute doesn’t reach the microphone and interfere with your score.</span></li>
              <li className="flex gap-3"><Clock className="mt-0.5 size-4 shrink-0 text-accent" /><span>You record for <strong>{durationText(confirm.voice?.length_s ?? 60)}</strong>, set by your teacher. You get <strong>one recording</strong> and no practice run. Stay on the page until it stops, then press <strong>Submit</strong>.</span></li>
            </ul>
          ) : (
          <ul className="flex flex-col gap-3 text-sm">
            <li className="flex gap-3"><Clock className="mt-0.5 size-4 shrink-0 text-accent" /><span>You get <strong>one attempt</strong>. Once you start, finish it in one sitting.</span></li>
            {confirm?.mode === 'guided' && (
              <li className="flex gap-3"><BookOpen className="mt-0.5 size-4 shrink-0 text-accent" /><span><strong>Preparation test:</strong> study flashcards first, and see the right answer after every question.</span></li>
            )}
            <li className="flex gap-3"><Maximize className="mt-0.5 size-4 shrink-0 text-accent" /><span>The test runs full-screen.</span></li>
            <li className="flex gap-3"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" /><span>Switching tabs or windows is logged; three switches flag the attempt for review.</span></li>
          </ul>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(null)}>Not yet</Button>
            <Button
              loading={opening}
              onClick={() => {
                if (!confirm) return
                if (confirm.mode === 'voice') return startVoice(confirm)
                if (confirm.mode === 'song') return navigate(`/student/song/${confirm.event_id}`)
                if (!confirm.ready) return toast.error('This test is still being prepared.')
                navigate(`/student/test/${confirm.event_id}?upload=${encodeURIComponent(confirm.upload_id)}`, { state: { test: confirm } })
              }}
            >
              {confirm?.mode === 'voice' ? 'Go to the recorder' : confirm?.mode === 'song' ? 'Open the recorder' : 'I’m ready — start'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}

/** Says before the test opens whether the camera is used. */
function CameraNote({ on, saved }: { on: boolean; saved: boolean }) {
  if (!on) return <li className="flex gap-3"><CameraOff className="mt-0.5 size-4 shrink-0 text-accent" /><span>Your <strong>voice</strong> is recorded. The camera is not used.</span></li>
  return (
    <li className="flex gap-3 rounded-lg bg-warning-soft p-3 text-warning-text">
      <Camera className="mt-0.5 size-4 shrink-0" />
      <span><strong>Your camera will be used.</strong> {saved ? 'Your teacher will see the video.' : 'It checks your face and takes one picture at the end.'} You can’t record without allowing the camera and microphone. Keep your whole face in view.</span>
    </li>
  )
}

function TestCard({ test, onStart }: { test: StudentTest; onStart?: () => void }) {
  return (
    <Card className="flex flex-col transition-colors hover:border-border-strong">
      <CardContent className="flex flex-1 flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-lg font-semibold">{test.title}</h3>
            <p className="mt-0.5 truncate text-sm text-muted-foreground">{test.filename}</p>
          </div>
          {test.attempted ? <Badge variant="success"><CheckCircle2 className="size-3" />Done</Badge>
            : test.ready ? <Badge variant="accent">Open</Badge>
            : <Badge variant="warning">Preparing</Badge>}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground tabular">
          {test.mode === 'song' ? (
            <span className="flex flex-col gap-0.5">
              <span className="flex items-center gap-1 font-semibold text-accent"><Disc3 className="size-4" />Song recording · out of {test.max_marks}</span>
              {test.song?.song && <span className="text-xs">{test.song.song}</span>}
              {test.song?.duration_s && <span className="text-xs">{durationText(test.song.duration_s)} · {test.song.video ? 'camera required' : 'no camera'}</span>}
            </span>
          ) : test.mode === 'voice' ? (
            <span className="flex flex-col gap-0.5">
              <span className="flex items-center gap-1 font-semibold text-accent"><Mic className="size-4" />Voice assessment · out of {test.max_marks}</span>
              {test.voice?.app === 'varisai' && <span className="text-xs">Varisai Studio · {test.voice.lesson_name} · {test.voice.raga_name} · key {test.voice.key} · {test.voice.bpm} BPM, {test.voice.speed_name}</span>}
              {test.voice && test.voice.app !== 'varisai' && <span className="text-xs">Swarasthana Exercise · {test.voice.raga_name} · middle note {test.voice.middle_note} · key {test.voice.key} · {test.voice.program === 'none' ? `${test.voice.bpm} BPM` : test.voice.program_name}</span>}
              {test.voice?.length_s && <span className="text-xs">{durationText(test.voice.length_s)} · {test.voice.video ? 'camera required' : 'no camera'}</span>}
              {!!test.voice?.student_can_change?.length && <span className="text-xs text-success-text">You can change some settings (shown in green).</span>}
            </span>
          ) : <>
            <span className="flex items-center gap-1 font-semibold text-accent"><BookOpen className="size-4" />Theory</span>
            <span>{test.num_questions} questions</span>
            <span>{test.max_marks} marks</span>
          </>}
          {test.mode === 'guided' && <span className="flex items-center gap-1 font-semibold text-accent"><GraduationCap className="size-4" />Preparation</span>}
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-4">
          {test.attempted ? (
            <>
              <span className="flex items-center gap-2 text-sm">
                <Trophy className="size-4 text-warning" />
                <span className="font-semibold tabular">{test.score ?? 0} / {test.max_marks}</span>
                {test.grade && <span className="text-muted-foreground">· {test.grade}</span>}
              </span>
              <div className="flex gap-2">
                {test.certificate && (
                  <Button asChild size="sm">
                    <Link to={`/student/certificate/${test.event_id}`}><Award />Certificate</Link>
                  </Button>
                )}
                <Button asChild variant="outline" size="sm">
                  <Link to={test.mode === 'voice' ? `/student/voice-result/${test.event_id}`
                    : test.mode === 'song' ? `/student/song-result/${test.event_id}`
                    : `/student/result/${test.event_id}?upload=${encodeURIComponent(test.upload_id)}`}>View result</Link>
                </Button>
              </div>
            </>
          ) : (
            <Button className="w-full" onClick={onStart} disabled={!test.ready}>
              {test.mode === 'voice' ? <><Mic />Start voice assessment</> : test.mode === 'song' ? <><Disc3 />Record your song</> : test.ready ? 'Start test' : 'Being prepared…'}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

/** Open practice on the Gurusish Music Platform for every student — not tied to a test, not marked. */
function MusicGymCard({ roll }: { roll: string }) {
  const practiceUrl = useMusicGymUrl(roll, '/practice')
  const studioUrl = useMusicGymUrl(roll, '/studio')
  return (
    <Card className="mt-8 border-accent/30 bg-accent-soft/40">
      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent"><Dumbbell className="size-5" /></span>
          <div>
            <h2 className="font-display text-lg font-semibold">Music Gym</h2>
            <p className="text-sm text-muted-foreground">
              Practise any time on the Gurusish Music Platform — sing the Swarasthana Exercise or follow a lesson in Varisai Studio. Practice isn’t marked; you can see it under Gym activity.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button asChild variant="accent" size="sm">
            <a href={practiceUrl} target="_blank" rel="noopener"><Mic />Swarasthana Exercise<ExternalLink className="opacity-70" /></a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={studioUrl} target="_blank" rel="noopener"><Music />Varisai Studio<ExternalLink className="opacity-70" /></a>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
