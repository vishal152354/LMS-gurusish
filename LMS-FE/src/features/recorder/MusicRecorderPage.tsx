import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { isAxiosError } from 'axios'
import { toast } from 'sonner'
import { ArrowLeft, CameraOff, CheckCircle2, Download, Mic, RotateCcw, Square, TriangleAlert } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn, durationText } from '@/lib/utils'
import { apiError } from '@/services/http'
import { recorderApi, type FaceCheck, type SavedRecording } from '@/services/recorderApi'
import { studentApi } from '@/services/studentApi'
import { toWav } from './wav'

const CHECK_EVERY_MS = 600
const CHECK_WIDTH = 640
const MAX_SECONDS = 10 * 60

type Phase = 'live' | 'recording' | 'saving' | 'done'
interface Singer { name: string; roll: string; song: string }
/** Set when the recorder is used for a song recording test. */
export interface SongAssignment extends Singer {
  eventId: string; title: string; instructions: string
  durationS: number | null   // the teacher's length: the recording stops and submits by itself. null: older test, the student stops it
  video: boolean | null      // camera required and the video kept / camera not used. null: older test, camera only checks the face
}

const VIDEO_TYPES = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/webm']
/** Record the camera and microphone together, small enough to submit (about 30 MB at the longest). */
function videoRecorder(stream: MediaStream, seconds: number) {
  const mimeType = VIDEO_TYPES.find((t) => MediaRecorder.isTypeSupported(t))
  return new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64_000, videoBitsPerSecond: Math.min(1_000_000, Math.round(240_000_000 / seconds)) })
}
interface Result { saved: SavedRecording; audioUrl: string; faceUrl: string }

/** Turn the backend's shouted warnings into a calmer sentence. */
function friendly(status: string) {
  const s = status.replace(/^WARNING:\s*/, '').toLowerCase()
  return s.charAt(0).toUpperCase() + s.slice(1).replace(' - ', ' — ')
}

function clock(seconds: number) {
  const s = Math.floor(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function grab(video: HTMLVideoElement, width: number, quality: number): Promise<Blob | null> {
  const w = Math.min(width, video.videoWidth)
  const h = Math.round((video.videoHeight * w) / video.videoWidth)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')?.drawImage(video, 0, 0, w, h)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
}

export default function MusicRecorderPage({ assignment }: { assignment?: SongAssignment } = {}) {
  const navigate = useNavigate()
  const state = useLocation().state as Partial<Singer> | null
  const initial = assignment ?? state ?? {}
  const [singer, setSinger] = useState<Singer>({ name: initial.name ?? '', roll: initial.roll ?? '', song: initial.song ?? '' })
  const [phase, setPhase] = useState<Phase>('live')
  const [camError, setCamError] = useState('')
  const [, setOpened] = useState(0)                   // re-render once the devices answer
  const [check, setCheck] = useState<FaceCheck | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [okShare, setOkShare] = useState<{ ok: number; all: number }>({ ok: 0, all: 0 })
  const [result, setResult] = useState<Result | null>(null)
  const [unsent, setUnsent] = useState<(() => void) | null>(null)   // sends the kept recording again

  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const filmRef = useRef<MediaRecorder | null>(null)
  const filmChunksRef = useRef<Blob[]>([])
  const camera = assignment?.video !== false          // off: the teacher chose voice only
  const limit = assignment?.durationS ?? MAX_SECONDS
  const fixed = !!assignment?.durationS
  const startedRef = useRef(0)
  const countsRef = useRef({ ok: 0, all: 0 })
  const phaseRef = useRef<Phase>('live')
  phaseRef.current = phase

  // Camera and microphone, asked for together like the offline app opened both.
  const openDevices = useCallback(async () => {
    setCamError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: camera && { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        // Music, not speech: keep the voice as sung.
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => undefined)
      }
    } catch (e) {
      const name = (e as DOMException)?.name
      setCamError(name === 'NotAllowedError'
        ? `${camera ? 'Camera and microphone' : 'Microphone'} access was blocked. This test must be recorded: allow ${camera ? 'both' : 'it'} in your browser’s address bar, then try again.`
        : name === 'NotFoundError' ? `No ${camera ? 'camera or ' : ''}microphone was found on this device.`
          : `Could not open the ${camera ? 'camera and ' : ''}microphone.`)
    }
    setOpened((n) => n + 1)
  }, [camera])

  useEffect(() => {
    void openDevices()
    return () => {
      if (recorderRef.current?.state === 'recording') {
        recorderRef.current.onstop = null   // leaving the page: don't save
        recorderRef.current.stop()
      }
      if (filmRef.current?.state === 'recording') filmRef.current.stop()
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [openDevices])

  // Face check loop: one small frame at a time, never more than one in flight.
  useEffect(() => {
    if (!camera || phase === 'saving' || phase === 'done') return
    let stopped = false
    let timer = 0
    const ctrl = new AbortController()
    const tick = async () => {
      const video = videoRef.current
      if (video && video.readyState >= 2 && video.videoWidth) {
        try {
          const frame = await grab(video, CHECK_WIDTH, 0.7)
          if (frame && !stopped) {
            const res = await recorderApi.check(frame, ctrl.signal)
            if (stopped) return
            setCheck(res)
            if (phaseRef.current === 'recording') {
              countsRef.current.all += 1
              if (res.ok) countsRef.current.ok += 1
              setOkShare({ ...countsRef.current })
            }
          }
        } catch {
          /* a dropped check is fine; the next one follows */
        }
      }
      if (!stopped) timer = window.setTimeout(tick, CHECK_EVERY_MS)
    }
    void tick()
    return () => { stopped = true; ctrl.abort(); window.clearTimeout(timer) }
  }, [phase, camera])

  // Recording clock. It stops at the teacher's length, or at 10 minutes.
  useEffect(() => {
    if (phase !== 'recording') return
    const id = window.setInterval(() => {
      const s = (performance.now() - startedRef.current) / 1000
      setElapsed(s)
      if (s >= limit) {
        if (!fixed) toast.info('Recordings stop at 10 minutes.')
        stop()
      }
    }, 250)
    return () => window.clearInterval(id)
  }, [phase])

  function start() {
    const stream = streamRef.current
    if (!stream) return
    if (singer.name.trim().length < 2) {
      toast.error('Enter the singer’s name first')
      return
    }
    const audioOnly = new MediaStream(stream.getAudioTracks())
    const rec = new MediaRecorder(audioOnly)
    chunksRef.current = []
    rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data) }
    rec.onstop = () => void finish(rec.mimeType)
    recorderRef.current = rec
    countsRef.current = { ok: 0, all: 0 }
    setOkShare({ ok: 0, all: 0 })
    setElapsed(0)
    setUnsent(null)
    startedRef.current = performance.now()
    filmRef.current = null
    if (assignment?.video) {
      filmChunksRef.current = []
      const film = videoRecorder(stream, limit)
      film.ondataavailable = (e) => { if (e.data.size) filmChunksRef.current.push(e.data) }
      filmRef.current = film
      film.start(1000)
    }
    rec.start(1000)
    setPhase('recording')
  }

  function stop() {
    if (recorderRef.current?.state === 'recording') {
      setElapsed((performance.now() - startedRef.current) / 1000)
      recorderRef.current.stop()
    }
  }

  async function finish(mimeType: string) {
    setPhase('saving')
    const durationS = (performance.now() - startedRef.current) / 1000
    try {
      const video = videoRef.current
      const face = camera && video ? await grab(video, 1280, 0.92) : null
      if (camera && !face) throw new Error('Could not take the face snapshot')
      const film = await stopFilm()
      const audio = await toWav(new Blob(chunksRef.current, { type: mimeType }))
      if (assignment) {
        await send(assignment.eventId, {
          event_id: assignment.eventId, roll_number: assignment.roll, durationS,
          faceChecks: countsRef.current.all, faceOkChecks: countsRef.current.ok, audio, face, video: film,
        })
        return
      }
      if (!face) return
      const saved = await recorderApi.save({
        name: singer.name.trim(), roll: singer.roll.trim(), song: singer.song.trim(), durationS,
        faceChecks: countsRef.current.all, faceOkChecks: countsRef.current.ok, audio, face,
      })
      setResult({ saved, audioUrl: URL.createObjectURL(audio), faceUrl: URL.createObjectURL(face) })
      setPhase('done')
      toast.success('Recording saved')
    } catch (e) {
      toast.error(assignment ? 'Your recording wasn’t submitted' : 'Could not save the recording', { description: apiError(e) })
      setPhase('live')
    }
  }

  /** The finished video, once the browser has handed over its last piece. */
  function stopFilm() {
    const film = filmRef.current
    if (!film) return Promise.resolve(null)
    const blob = () => new Blob(filmChunksRef.current, { type: film.mimeType || 'video/webm' })
    if (film.state === 'inactive') return Promise.resolve(blob())
    return new Promise<Blob>((resolve) => { film.onstop = () => resolve(blob()); film.stop() })
  }

  /** Send a test recording. If the connection drops, keep it so the student needn't sing again. */
  async function send(eventId: string, recording: Parameters<typeof studentApi.songSubmit>[0]) {
    setPhase('saving')
    setUnsent(null)
    try {
      const r = await studentApi.songSubmit(recording)
      toast.success('Submitted to your teacher', { description: `Your score: ${r.score} / ${r.max_marks}` })
      navigate(`/student/song-result/${eventId}`, { replace: true })
    } catch (e) {
      const status = isAxiosError(e) ? e.response?.status : undefined
      if (!status || status >= 500) setUnsent(() => () => void send(eventId, recording))
      toast.error('Your recording wasn’t submitted', { description: apiError(e) })
      setPhase('live')
    }
  }

  function again() {
    if (result) {
      URL.revokeObjectURL(result.audioUrl)
      URL.revokeObjectURL(result.faceUrl)
    }
    setResult(null)
    setCheck(null)
    setElapsed(0)
    setPhase('live')
  }

  const ready = !!streamRef.current && !camError
  const recording = phase === 'recording'
  const okPercent = okShare.all ? Math.round((100 * okShare.ok) / okShare.all) : null
  const fileBase = `${(singer.roll || singer.name).trim().replace(/[^A-Za-z0-9]+/g, '_') || 'recording'}`

  return (
    <div className="flex min-h-screen flex-col">
      <header className="brand-bar shadow-[0_6px_20px_rgb(90_79_192/0.25)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 lg:px-8">
          <Brand subtitle={assignment ? 'Song recording test' : 'Music recorder'} />
          <Button asChild variant="ghost" size="sm" className="text-white/90 hover:bg-white/15 hover:text-white">
            <Link to={assignment ? '/student' : '/'}><ArrowLeft />Back</Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-8 lg:grid-cols-[1.6fr_1fr] lg:px-8">
        <section className="flex flex-col gap-3">
          {phase === 'done' && result ? (
            <Card>
              <CardContent className="flex flex-col gap-5 p-6">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-success" />
                  <div>
                    <h1 className="font-display text-xl font-bold">Recording saved</h1>
                    <p className="text-sm text-muted-foreground">
                      {result.saved.name}{result.saved.roll && ` · ${result.saved.roll}`}{result.saved.song && ` · “${result.saved.song}”`} · {clock(result.saved.duration_s)}
                    </p>
                  </div>
                </div>
                <audio controls src={result.audioUrl} className="w-full" />
                <img src={result.faceUrl} alt="Face snapshot taken when the recording stopped" className="w-full rounded-xl border border-border" />
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline"><a href={result.audioUrl} download={`${fileBase}_audio.wav`}><Download />Audio (WAV)</a></Button>
                  <Button asChild variant="outline"><a href={result.faceUrl} download={`${fileBase}_face.jpg`}><Download />Face snapshot</a></Button>
                  <Button onClick={again} className="ml-auto"><RotateCcw />Record again</Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="relative overflow-hidden rounded-2xl bg-black shadow-[0_20px_50px_rgb(108_93_211/0.15)]">
                <video ref={videoRef} muted playsInline className="aspect-video w-full -scale-x-100 object-cover" />
                {!camera && !camError && phase !== 'saving' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
                    <Mic className={cn('size-12', recording && 'animate-pulse')} /><p className="text-sm">Voice only. The camera is off.</p>
                  </div>
                )}
                {check?.faces.map((f, i) => (
                  <div key={i}
                    className={cn('pointer-events-none absolute rounded-md border-2', f.ok ? 'border-success' : 'border-warning')}
                    style={{
                      // the preview is mirrored, so mirror the box too
                      left: `${(100 * (check.width - f.x - f.w)) / check.width}%`,
                      top: `${(100 * f.y) / check.height}%`,
                      width: `${(100 * f.w) / check.width}%`,
                      height: `${(100 * f.h) / check.height}%`,
                    }} />
                ))}
                {check && (
                  <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white">
                    Faces: {check.faces.length}
                  </span>
                )}
                {recording && (
                  <span className="absolute right-3 top-3 flex items-center gap-1.5 rounded-full bg-destructive px-3 py-1 text-xs font-bold text-white">
                    <span className="size-2 animate-pulse rounded-full bg-white" />REC {clock(fixed ? Math.max(0, Math.ceil(limit - elapsed)) : elapsed)}{fixed && ' left'}
                  </span>
                )}
                {camError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white">
                    <CameraOff className="size-8" />
                    <p className="max-w-sm text-sm">{camError}</p>
                    <Button variant="accent" size="sm" onClick={() => void openDevices()}>Try again</Button>
                  </div>
                )}
                {phase === 'saving' && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-sm font-semibold text-white">{assignment ? 'Submitting and scoring your recording…' : 'Saving the recording…'}</div>
                )}
              </div>
              {camera && <div role="status" aria-live="polite"
                className={cn('flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold',
                  !check ? 'bg-muted text-muted-foreground'
                    : check.ok ? 'bg-success-soft text-success-text' : 'bg-warning-soft text-warning-text')}>
                {check?.ok ? <CheckCircle2 className="size-4 shrink-0" /> : <TriangleAlert className="size-4 shrink-0" />}
                {!check ? (camError ? 'Camera is off' : 'Checking your face…') : friendly(check.status)}
              </div>}
            </>
          )}
        </section>

        <aside className="flex flex-col gap-4">
          <Card>
            <CardContent className="flex flex-col gap-4 p-6">
              <div>
                <h2 className="font-display text-lg font-bold">{assignment?.title ?? 'Song assessment'}</h2>
                {assignment?.instructions && <p className="mt-1 text-sm font-semibold">{assignment.instructions}</p>}
                <p className="mt-1 text-sm text-muted-foreground">
                  {camera ? 'Sing with your whole face in view: one person, both eyes visible, centred in the frame. ' : ''}
                  {assignment?.video ? 'You are being recorded on camera, and your teacher will see the video.'
                    : camera ? 'Your voice is recorded; the camera only checks your face and takes one snapshot at the end.'
                      : 'Only your voice is recorded.'}
                </p>
                {fixed && <p className="mt-2 rounded-lg bg-accent-soft px-3 py-2 text-sm font-semibold">You record for {durationText(limit)}. It stops and submits by itself.</p>}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="rec-name">Singer’s name</Label>
                <Input id="rec-name" value={singer.name} maxLength={80} disabled={!!assignment || phase !== 'live'}
                  onChange={(e) => setSinger((s) => ({ ...s, name: e.target.value }))} placeholder="Full name" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="rec-roll">Roll number{!assignment && <span className="font-normal text-subtle-foreground"> (optional)</span>}</Label>
                  <Input id="rec-roll" value={singer.roll} maxLength={32} disabled={!!assignment || phase !== 'live'}
                    onChange={(e) => setSinger((s) => ({ ...s, roll: e.target.value }))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="rec-song">Song{!assignment && <span className="font-normal text-subtle-foreground"> (optional)</span>}</Label>
                  <Input id="rec-song" value={singer.song} maxLength={120} disabled={!!assignment || phase !== 'live'}
                    placeholder={assignment ? 'Your choice' : undefined}
                    onChange={(e) => setSinger((s) => ({ ...s, song: e.target.value }))} />
                </div>
              </div>
              {phase === 'live' && unsent && (
                <div className="flex flex-col gap-2 rounded-lg bg-warning-soft p-3 text-sm">
                  <p>Your recording is still here. Stay on this page, check your internet and submit it again.</p>
                  <Button onClick={unsent}><RotateCcw />Submit again</Button>
                </div>
              )}
              {phase === 'live' && !unsent && (
                <Button size="lg" onClick={start} disabled={!ready}><Mic />Start recording</Button>
              )}
              {recording && fixed && (
                <div role="timer" className="rounded-lg bg-destructive px-4 py-3 text-center font-bold text-white">Recording · {clock(Math.max(0, Math.ceil(limit - elapsed)))} left</div>
              )}
              {recording && !fixed && (
                <Button size="lg" variant="destructive" onClick={stop}><Square />{assignment ? 'Stop and submit' : 'Stop recording'} · {clock(elapsed)}</Button>
              )}
              {phase === 'saving' && <Button size="lg" loading disabled>{assignment ? 'Submitting…' : 'Saving…'}</Button>}
              {phase === 'done' && <Button size="lg" variant="outline" onClick={again}><RotateCcw />Record again</Button>}
            </CardContent>
          </Card>

          {camera && (recording || phase === 'done') && (
            <Card>
              <CardContent className="p-6">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">Face in view</p>
                {phase === 'done' && result ? (
                  <>
                    <p className="mt-1 font-display text-3xl font-bold">{result.saved.face_ok_percent ?? '—'}{result.saved.face_ok_percent != null && '%'}</p>
                    <p className="mt-1 text-sm text-muted-foreground">of checks during the song showed one full face.</p>
                    <p className={cn('mt-3 text-sm font-semibold', result.saved.snapshot_ok ? 'text-success-text' : 'text-warning-text')}>
                      Snapshot: {friendly(result.saved.snapshot_status)}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 font-display text-3xl font-bold">{okPercent ?? '—'}{okPercent != null && '%'}</p>
                    <p className="mt-1 text-sm text-muted-foreground">of checks so far showed one full face.</p>
                  </>
                )}
              </CardContent>
            </Card>
          )}
          <p className="text-center text-xs text-subtle-foreground">{assignment ? `You can submit one recording. Your teacher can play it${camera && !assignment.video ? ' and sees the face snapshot' : ''}.` : 'Up to 10 minutes per recording. Saved as a WAV file with a face snapshot.'}</p>
        </aside>
      </main>
    </div>
  )
}
