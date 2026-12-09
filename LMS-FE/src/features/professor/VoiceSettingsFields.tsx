import { useEffect, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { professorApi } from '@/services/professorApi'
import type { VoiceOptions, VoiceSettingsInput } from '@/types/api'

export const DEFAULT_VOICE: VoiceSettingsInput = {
  raga: 'mmg', principal_index: 7, key: 'G#', bpm: 60, program: 'none', strictness: 'standard', drone: true,
}

function Pick({ label, value, onChange, options, hint }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; hint?: string
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-semibold">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-9" aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>
      {hint && <span className="text-[11px] leading-snug text-muted-foreground">{hint}</span>}
    </label>
  )
}

/** The Voice Practice settings a teacher fixes for a voice assessment; students can't change them. */
export function VoiceSettingsFields({ value, onChange }: { value: VoiceSettingsInput; onChange: (v: VoiceSettingsInput) => void }) {
  const [options, setOptions] = useState<VoiceOptions | null>(null)
  useEffect(() => { professorApi.voiceOptions().then(setOptions).catch(() => setOptions(null)) }, [])
  if (!options) return <Skeleton className="h-56 rounded-lg" />

  const raga = options.ragas.find((r) => r.value === value.raga) ?? options.ragas[0]
  const set = (patch: Partial<VoiceSettingsInput>) => onChange({ ...value, ...patch })
  const bpmOk = value.bpm >= 30 && value.bpm <= 240

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted p-3">
      <div>
        <p className="text-sm font-semibold">Voice Practice settings</p>
        <p className="text-xs text-muted-foreground">Students sing with exactly these settings — they can only adjust volumes.</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Pick label="Raga" value={raga.value} options={raga ? options.ragas : []}
          onChange={(v) => { const r = options.ragas.find((x) => x.value === v)!; set({ raga: v, principal_index: r.default_middle }) }} />
        <Pick label="Middle note" value={String(value.principal_index)}
          options={raga.middle_notes.map((m) => ({ value: String(m.value), label: m.label }))}
          onChange={(v) => set({ principal_index: Number(v) })} hint="Sung with the note just above and below." />
        <Pick label="Key (pitch of Sa)" value={value.key} options={options.keys} onChange={(v) => set({ key: v })} />
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-xs font-semibold">Tempo (BPM)</span>
          <Input type="number" min={30} max={240} value={value.bpm} disabled={value.program !== 'none'}
            onChange={(e) => set({ bpm: Number(e.target.value) })} className={cn('h-9', !bpmOk && 'border-destructive')} aria-label="Tempo in BPM" />
          <span className={cn('text-[11px] leading-snug', bpmOk ? 'text-muted-foreground' : 'text-destructive-text')}>
            {value.program !== 'none' ? 'Set by the challenge routine.' : bpmOk ? '30 to 240.' : 'Enter a tempo from 30 to 240.'}
          </span>
        </label>
        <Pick label="Challenge routine" value={value.program} options={options.programs} onChange={(v) => set({ program: v })} />
        <Pick label="Scoring strictness" value={value.strictness} options={options.strictness}
          onChange={(v) => set({ strictness: v as VoiceSettingsInput['strictness'] })} hint="How close counts as in tune." />
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={value.drone} onChange={(e) => set({ drone: e.target.checked })} className="size-4 accent-[var(--color-accent)]" />
        Tanpura drone on
      </label>
      <p className="text-[11px] text-muted-foreground">Voice feedback stays on — the microphone only scores with it.</p>
    </div>
  )
}

export const voiceSettingsValid = (v: VoiceSettingsInput) => v.program !== 'none' || (v.bpm >= 30 && v.bpm <= 240)
