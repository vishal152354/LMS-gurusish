import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { apiError } from '@/services/http'
import type { SongDetails } from '@/types/api'

/** What only the test's teacher gets: the recording, the face snapshot and the right to change the score. */
export interface SongTeacherTools {
  audioUrl: string
  faceUrl: string
  videoUrl: string
  save: (score: number, comment: string) => Promise<void>
}

/** A song recording's details: how the score came about, and for the teacher the recording itself. */
export function SongResultDetails({ song, teacher }: { song: SongDetails; teacher?: SongTeacherTools }) {
  const facts: [string, string][] = [
    ['Notes in tune', `${song.in_tune_percent}%`],
    ['Average distance', `${song.average_cents_off} cents`],
    ['Notes scored', String(song.notes)],
    ['Recording', `${Math.floor(song.duration_sec / 60)}m ${Math.round(song.duration_sec % 60)}s`],
    ...(song.face_ok_percent != null ? [['Face in view', `${song.face_ok_percent}%`] as [string, string]] : []),
    ...(song.teacher_marked ? [['Automatic score', `${song.auto_score} / 100`] as [string, string]] : []),
  ]
  return (
    <div className="flex flex-col gap-3">
      {song.song && <p className="text-sm">Song: <span className="font-semibold">{song.song}</span></p>}
      {teacher && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {song.video ? <video controls playsInline preload="none" poster={teacher.faceUrl} src={teacher.videoUrl} className="aspect-video w-full rounded-lg bg-black sm:w-64" />
            : song.face !== false && <img src={teacher.faceUrl} alt="Snapshot taken at the end of the recording" loading="lazy" className="h-20 w-auto self-start rounded-lg border border-border" />}
          <audio controls preload="none" src={teacher.audioUrl} aria-label="The recording’s sound" className="w-full min-w-0 flex-1" />
        </div>
      )}
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
        {facts.map(([k, v]) => (
          <div key={k} className="rounded-lg border border-border bg-card px-3 py-2"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-semibold tabular">{v}</dd></div>
        ))}
      </dl>
      {song.comment && <p className="rounded-lg bg-accent-soft px-3 py-2 text-sm"><span className="font-semibold">Teacher’s comment: </span>{song.comment}</p>}
      <p className="text-xs leading-relaxed text-muted-foreground">
        {song.teacher_marked ? 'The score was set by the teacher.' : 'This score is automatic. It measures only how well the steady notes are in tune, not the song choice, words, rhythm or expression.'}
        {teacher && !song.teacher_marked && ' Listen to the recording and change the score if you need to.'}
      </p>
      {teacher && <RemarkForm song={song} save={teacher.save} />}
    </div>
  )
}

function RemarkForm({ song, save }: { song: SongDetails; save: SongTeacherTools['save'] }) {
  const [score, setScore] = useState(String(song.score))
  const [comment, setComment] = useState(song.comment ?? '')
  const [busy, setBusy] = useState(false)
  return (
    <form className="flex flex-wrap items-end gap-2 border-t border-border pt-3" onSubmit={async (e) => {
      e.preventDefault()
      const n = Number(score)
      if (!score.trim() || !(n >= 0 && n <= 100)) return void toast.error('Enter a score from 0 to 100')
      setBusy(true)
      try { await save(n, comment.trim()); toast.success('Score saved') }
      catch (err) { toast.error('Could not save the score', { description: apiError(err) }) }
      finally { setBusy(false) }
    }}>
      <div className="flex w-24 flex-col gap-1"><Label htmlFor="song-score">Score / 100</Label>
        <Input id="song-score" inputMode="decimal" value={score} onChange={(e) => setScore(e.target.value)} /></div>
      <div className="flex min-w-40 flex-1 flex-col gap-1"><Label htmlFor="song-comment">Comment for the student</Label>
        <Input id="song-comment" value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} placeholder="Optional" /></div>
      <Button type="submit" size="sm" className="h-10" loading={busy}>Save score</Button>
    </form>
  )
}
