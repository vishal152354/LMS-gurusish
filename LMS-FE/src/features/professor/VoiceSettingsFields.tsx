import { type ReactNode } from 'react'
import { Lock, LockOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn, durationText } from '@/lib/utils'
import { RecordingFields, VOICE_LENGTHS } from './RecordingFields'
import type { VoiceOptions, VoiceSettingKey, VoiceSettingsInput } from '@/types/api'

export const DEFAULT_VOICE: VoiceSettingsInput = {
  raga: 'mmg', principal_index: 7, key: 'G#', bpm: 60, program: 'none', strictness: 'standard', drone: true, student_can_change: [],
  duration_s: 60, video: false,
}

const ALL: VoiceSettingKey[] = ['raga', 'principal_index', 'key', 'bpm', 'program', 'strictness', 'drone']

/** One setting with its lock switch: red = locked for students, green = students can change it. */
export function Setting({ label, open, onToggle, hint, badHint, children, className, fixed }: {
  label: string; open: boolean; onToggle: () => void; hint?: string; badHint?: boolean; children: ReactNode; className?: string
  fixed?: boolean   // the switch does nothing here (a routine sets the tempo)
}) {
  const Icon = open ? LockOpen : Lock
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5 rounded-lg border p-2.5 transition-colors',
      open ? 'border-success/50 bg-success-soft' : 'border-destructive/40 bg-destructive-soft', className)}>
      <span className="text-xs font-semibold">{label}</span>
      {children}
      {hint && <span className={cn('text-[11px] leading-snug', badHint ? 'font-semibold text-destructive-text' : 'text-muted-foreground')}>{hint}</span>}
      <button type="button" role="switch" aria-checked={open} aria-label={`Students can change ${label.toLowerCase()}`} disabled={fixed} onClick={onToggle}
        className={cn('mt-auto flex cursor-pointer items-center gap-1.5 self-start rounded-full py-0.5 text-left text-[11px] font-semibold leading-tight disabled:cursor-not-allowed disabled:opacity-60',
          open ? 'text-success-text' : 'text-destructive-text')}>
        <span className={cn('flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors', open ? 'bg-success' : 'bg-destructive')}>
          <span className={cn('flex size-4 items-center justify-center rounded-full bg-white transition-transform', open && 'translate-x-4')}><Icon className="size-2.5" /></span>
        </span>
        {open ? 'Student can change' : 'Locked'}
      </button>
    </div>
  )
}

export function Choice({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-9 bg-card" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  )
}

/** The Swarasthana Exercise settings for a voice assessment, and which of them students may change. */
export function VoiceSettingsFields({ value, onChange, options }: { value: VoiceSettingsInput; onChange: (v: VoiceSettingsInput) => void; options: VoiceOptions }) {
  const raga = options.ragas.find((r) => r.value === value.raga) ?? options.ragas[0]
  const set = (patch: Partial<VoiceSettingsInput>) => onChange({ ...value, ...patch })
  const bpmOk = value.bpm >= 30 && value.bpm <= 240
  const allowed = value.student_can_change
  const routine = value.program !== 'none'
  const tempoFixed = routine && !allowed.includes('program')   // a locked routine sets its own tempo
  const lock = (k: VoiceSettingKey) => ({
    open: allowed.includes(k) && !(k === 'bpm' && tempoFixed),
    onToggle: () => set({ student_can_change: allowed.includes(k) ? allowed.filter((x) => x !== k) : [...allowed, k] }),
  })

  const routineSeconds = options.programs.find((p) => p.value === value.program)?.seconds
  const routineOpen = allowed.includes('program')

  return (
    <>
    <RecordingFields seconds={value.duration_s} video={value.video} lengths={VOICE_LENGTHS} onChange={set}
      lengthNote={routineSeconds ? `${durationText(routineSeconds)}, set by the routine` : undefined} />
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted p-3">
      <div>
        <p className="text-sm font-semibold">Swarasthana Exercise settings</p>
        <p className="text-xs text-muted-foreground">
          Choose each setting, then use its switch to decide if students may change it. <b className="text-destructive-text">Red</b> is
          locked to your choice. <b className="text-success-text">Green</b> starts with your choice, and students can change it. Volumes are always theirs.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={!allowed.length} onClick={() => set({ student_can_change: [] })}><Lock />Lock all</Button>
          <Button type="button" size="sm" variant="outline" disabled={allowed.length === ALL.length} onClick={() => set({ student_can_change: ALL })}><LockOpen />Let students change all</Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <Setting label="Raga" {...lock('raga')}>
          <Choice label="Raga" value={raga.value} options={options.ragas}
            onChange={(v) => { const r = options.ragas.find((x) => x.value === v)!; set({ raga: v, principal_index: r.default_middle }) }} />
        </Setting>
        <Setting label="Middle note" {...lock('principal_index')} hint={allowed.includes('raga') && !allowed.includes('principal_index')
          ? 'In a raga without this note, students sing Sa.' : 'Sung with the note just above and below.'}>
          <Choice label="Middle note" value={String(value.principal_index)}
            options={raga.middle_notes.map((m) => ({ value: String(m.value), label: m.label }))}
            onChange={(v) => set({ principal_index: Number(v) })} />
        </Setting>
        <Setting label="Key (pitch of Sa)" {...lock('key')}>
          <Choice label="Key (pitch of Sa)" value={value.key} options={options.keys} onChange={(v) => set({ key: v })} />
        </Setting>
        <Setting label="Tempo (BPM)" {...lock('bpm')} fixed={tempoFixed} badHint={!routine && !bpmOk}
          hint={routine ? 'Set by the challenge routine.' : bpmOk ? '30 to 240.' : 'Enter a tempo from 30 to 240.'}>
          <Input type="number" min={30} max={240} value={value.bpm} disabled={routine}
            onChange={(e) => set({ bpm: Number(e.target.value) })} className={cn('h-9 bg-card', !bpmOk && 'border-destructive')} aria-label="Tempo in BPM" />
        </Setting>
        <Setting label="Challenge routine" {...lock('program')} hint={routineOpen ? 'Each routine has its own length, so recordings may differ.' : undefined}>
          <Choice label="Challenge routine" value={value.program} options={options.programs} onChange={(v) => set({ program: v })} />
        </Setting>
        <Setting label="Scoring strictness" {...lock('strictness')} hint={allowed.includes('strictness')
          ? 'Students can pick Gentle, which gives higher scores.' : 'How close counts as in tune.'}>
          <Choice label="Scoring strictness" value={value.strictness} options={options.strictness}
            onChange={(v) => set({ strictness: v as VoiceSettingsInput['strictness'] })} />
        </Setting>
        <Setting label="Tanpura drone" {...lock('drone')} className="col-span-2">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={value.drone} onChange={(e) => set({ drone: e.target.checked })} className="size-4 accent-[var(--color-accent)]" />
            Play the tanpura
          </label>
        </Setting>
      </div>
      <p className="text-[11px] text-muted-foreground">Voice feedback stays on — the microphone only scores with it.</p>
    </div>
    </>
  )
}

export const voiceSettingsValid = (v: VoiceSettingsInput) => v.program !== 'none' || (v.bpm >= 30 && v.bpm <= 240)
