import { Camera, CameraOff, Clock } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn, durationText } from '@/lib/utils'

export const VOICE_LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240, 300]
export const SONG_LENGTHS = [30, 60, 90, 120, 180, 240, 300, 420, 600]

const CAMERA = [
  { on: true, label: 'Camera required', hint: 'Students can’t record without it. You get the video.', icon: Camera },
  { on: false, label: 'No camera', hint: 'Only the voice is recorded.', icon: CameraOff },
]

/** How long a singing test's recording is, and whether it's on camera. Students can change neither. */
export function RecordingFields({ seconds, video, lengths, onChange, lengthNote }: {
  seconds: number; video: boolean; lengths: number[]
  onChange: (patch: { duration_s?: number; video?: boolean }) => void
  lengthNote?: string   // shown instead of the length when something else decides it
}) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted p-3">
      <div>
        <p className="text-sm font-semibold">Recording</p>
        <p className="text-xs text-muted-foreground">The same for every student. Each one makes a single recording, which stops by itself.</p>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm font-medium"><Clock className="size-4 text-accent" />Length</span>
        {lengthNote ? <span className="text-right text-sm text-muted-foreground">{lengthNote}</span> : (
          <Select value={String(seconds)} onValueChange={(v) => onChange({ duration_s: Number(v) })}>
            <SelectTrigger className="h-9 w-36 bg-card" aria-label="Recording length"><SelectValue /></SelectTrigger>
            <SelectContent>{lengths.map((s) => <SelectItem key={s} value={String(s)}>{durationText(s)}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Camera">
        {CAMERA.map(({ on, label, hint, icon: Icon }) => (
          <button key={label} type="button" role="radio" aria-checked={video === on} onClick={() => onChange({ video: on })}
            className={cn('flex cursor-pointer flex-col gap-1 rounded-lg border p-2.5 text-left transition-colors',
              video === on ? 'border-accent/60 bg-accent-soft ring-1 ring-accent/40' : 'border-border bg-card hover:border-border-strong')}>
            <span className="flex items-center gap-2 text-sm font-semibold"><Icon className="size-4 shrink-0" />{label}</span>
            <span className="text-xs leading-snug text-muted-foreground">{hint}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
