import { Camera, CameraOff, Clock, Lock, LockOpen, Mic, Music } from 'lucide-react'
import { cn, durationText } from '@/lib/utils'
import type { SwaraStat, VoiceDetails, VoiceSettingKey, VoiceSettings } from '@/types/api'

/** Octave marks used in Carnatic notation: a dot above for upper, below for lower. */
const swaraLabel = (s: SwaraStat) => `${s.name}${s.octave > 0 ? '̇' : s.octave < 0 ? '̣' : ''}`
const tone = (score: number) => (score >= 70 ? 'bg-success' : score >= 45 ? 'bg-warning' : 'bg-destructive')
const textTone = (score: number) => (score >= 70 ? 'text-success-text' : score >= 45 ? 'text-warning-text' : 'text-destructive-text')

/** "+12¢ sharp" / "−8¢ flat" / "on pitch" from an average distance in cents. */
function pitchNote(offset: number | null) {
  if (offset == null) return 'not heard'
  const c = Math.round(offset)
  if (Math.abs(c) <= 5) return 'on pitch'
  return `${c > 0 ? '+' : '−'}${Math.abs(c)}¢ ${c > 0 ? 'sharp' : 'flat'}`
}

/** The name of the exercise a voice assessment is sung in. */
export const voiceAppName = (s?: Pick<VoiceSettings, 'app'> | null) => (s?.app === 'varisai' ? 'Varisai Studio' : 'Swarasthana Exercise')

/** Green = the student may change (or, on a result, chose) it; red = locked by the teacher. */
export function VoiceSettingsChips({ settings, className }: { settings: VoiceSettings; className?: string }) {
  const free = settings.student_can_change ?? []
  const changed = settings.student_changed ?? []
  const varisai = settings.app === 'varisai'
  const chips: [VoiceSettingKey | 'fixed', string][] = varisai ? [
    ['fixed', settings.lesson_name ?? 'Lesson'],
    ['raga', settings.raga_name],
    ['key', `Key ${settings.key}`],
    ['fixed', `${settings.bpm} BPM`],
    ['fixed', settings.speed_name ?? ''],
    ['fixed', settings.guru_mode_name ?? ''],
  ] : [
    ['raga', settings.raga_name],
    ['principal_index', `Middle note ${settings.middle_note}`],
    ['key', `Key ${settings.key}`],
  ]
  if (varisai && (settings.times ?? 1) > 1) chips.push(['fixed', `${settings.times} times through`])
  if (!varisai && settings.program === 'none') chips.push(['bpm', `${settings.bpm} BPM`])
  if (!varisai && (settings.program !== 'none' || free.includes('program'))) chips.push(['program', settings.program === 'none' ? 'No challenge' : settings.program_name ?? ''])
  const facts: [typeof Clock, string][] = [[varisai ? Music : Mic, voiceAppName(settings)]]
  if (settings.duration_s) facts.push(
    [Clock, durationText(settings.length_s ?? settings.duration_s)],
    settings.video ? [Camera, 'Camera required'] : [CameraOff, 'No camera'],
  )
  chips.push(['strictness', settings.strictness_name], ['drone', settings.drone ? 'Tanpura on' : 'Tanpura off'])
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5 text-xs', className)}>
      {facts.map(([Icon, text]) => (
        <span key={text} className="flex items-center gap-1 rounded-full border border-border-strong bg-card px-2 py-0.5 font-medium"><Icon className="size-3 shrink-0" />{text}</span>
      ))}
      {chips.map(([k, text]) => {
        const open = k !== 'fixed' && free.includes(k)
        const Icon = open ? LockOpen : Lock
        return (
          <span key={text} title={open ? 'Students can change this' : 'Locked by the teacher'}
            className={cn('flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium',
              open ? 'border-success/50 bg-success-soft text-success-text' : 'border-destructive/30 bg-destructive-soft text-destructive-text')}>
            <Icon className="size-3 shrink-0" aria-label={open ? 'Students can change:' : 'Locked:'} />{text}{k !== 'fixed' && changed.includes(k) && <b className="font-semibold">· student’s choice</b>}
          </span>
        )
      })}
    </div>
  )
}

/** The recording a student submitted; only the test's own teacher gets these. */
export interface VoiceTeacherTools { audioUrl: string; videoUrl: string }

/** What a student sang in a voice assessment: the teacher's settings, the totals and every swara. */
export function VoiceResultDetails({ voice, compact = false, teacher }: { voice: VoiceDetails; compact?: boolean; teacher?: VoiceTeacherTools }) {
  const stats = [...(voice.swara_stats ?? [])].sort((a, b) => b.octave - a.octave)
  const minutes = voice.duration_sec ? `${Math.floor(voice.duration_sec / 60)}m ${Math.round(voice.duration_sec % 60)}s` : null
  return (
    <div className="flex flex-col gap-3">
      {teacher && (voice.video
        ? <video controls playsInline preload="none" src={teacher.videoUrl} aria-label="The student’s video" className="aspect-video w-full max-w-sm rounded-lg bg-black" />
        : voice.audio && <audio controls preload="none" src={teacher.audioUrl} aria-label="The student’s recording" className="w-full max-w-md" />)}
      {teacher && (voice.takes ?? 0) > 1 && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs font-semibold text-warning-text">Started recording {voice.takes} times. This is the one they submitted.</p>
      )}
      {voice.settings && (
        <div>
          <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Lock className="size-3" />{voice.settings.student_changed?.length ? 'Settings used' : 'Sung with the teacher’s settings'}
          </p>
          <VoiceSettingsChips settings={voice.settings} />
        </div>
      )}
      <dl className={cn('grid gap-2 text-sm', compact ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4')}>
        <div className="rounded-lg border border-border bg-card px-3 py-2"><dt className="text-xs text-muted-foreground">Voice match</dt><dd className={cn('font-semibold tabular', textTone(voice.score))}>{voice.score}%</dd></div>
        <div className="rounded-lg border border-border bg-card px-3 py-2"><dt className="text-xs text-muted-foreground">Notes scored</dt><dd className="font-semibold tabular">{voice.notes}</dd></div>
        {minutes && <div className="rounded-lg border border-border bg-card px-3 py-2"><dt className="text-xs text-muted-foreground">Time sung</dt><dd className="font-semibold tabular">{minutes}</dd></div>}
        {!compact && voice.completed_routine != null && (
          <div className="rounded-lg border border-border bg-card px-3 py-2"><dt className="text-xs text-muted-foreground">Exercise</dt><dd className="font-semibold">{voice.completed_routine ? 'Completed' : 'Stopped early'}</dd></div>
        )}
      </dl>
      {stats.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-3 py-2 font-semibold">Swara</th><th className="px-3 py-2 font-semibold">Score</th>
                <th className="px-3 py-2 font-semibold">In tune</th><th className="px-3 py-2 font-semibold">Pitch</th>
                <th className="px-3 py-2 text-right font-semibold">Checks</th></tr>
            </thead>
            <tbody>
              {stats.map((s) => (
                <tr key={`${s.name}${s.octave}`} className="border-t border-border">
                  <td className="px-3 py-2 font-semibold">{swaraLabel(s)}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', tone(s.score))} style={{ width: `${Math.max(2, Math.min(100, s.score))}%` }} /></div>
                      <span className="tabular">{Math.round(s.score)}%</span>
                    </div>
                  </td>
                  <td className="px-3 py-2 tabular">{Math.round((s.inTune ?? 0) * 100)}%</td>
                  <td className={cn('px-3 py-2 text-xs', s.offset != null && Math.abs(s.offset) > 15 ? 'text-warning-text' : 'text-muted-foreground')}>{pitchNote(s.offset)}</td>
                  <td className="px-3 py-2 text-right tabular text-muted-foreground">{s.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
