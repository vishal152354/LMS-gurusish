import { Lock, LockOpen, Mic, Music } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cn, durationText } from '@/lib/utils'
import type { VarisaiOptions, VarisaiSettingsInput, VoiceApp, VoiceOptions, VoiceSettingKey, VoiceSettingsInput } from '@/types/api'
import { RecordingFields } from './RecordingFields'
import { Choice, Setting, VoiceSettingsFields } from './VoiceSettingsFields'

export const DEFAULT_VARISAI: VarisaiSettingsInput = {
  app: 'varisai', lesson: 'sarali_1', raga: 'mayamalavagowla', key: 'C', bpm: 60, speed: '1', guru_mode: 'solo', rep_unit: 'line', times: 1,
  strictness: 'standard', drone: true, student_can_change: [], video: false,
}
const ALL: VoiceSettingKey[] = ['raga', 'key', 'strictness', 'drone']

const APPS: { key: VoiceApp; label: string; hint: string; icon: typeof Mic }[] = [
  { key: 'swarasthana', label: 'Swarasthana Exercise', hint: 'Three notes around a middle note, for as long as you set.', icon: Mic },
  { key: 'varisai', label: 'Varisai Studio', hint: 'A varisai, alankaram or geetham, sung along with the lesson.', icon: Music },
]

const lessonOf = (v: VarisaiSettingsInput, o: VarisaiOptions) => o.categories.flatMap((c) => c.lessons).find((l) => l.value === v.lesson)

/** How long the lesson lasts: 4 beats in and 4 out, and every swara once (twice in Guru-Shishya). The server uses the same rule. */
function varisaiSeconds(v: VarisaiSettingsInput, o: VarisaiOptions) {
  const beats = lessonOf(v, o)?.beats ?? 0
  return Math.round((60 / v.bpm) * (8 + (beats * v.times * (v.guru_mode === 'guru_shishya' ? 2 : 1)) / Number(v.speed)))
}

/** Why these settings can't be used, or null. */
export function varisaiProblem(v: VarisaiSettingsInput, o?: VarisaiOptions | null): string | null {
  if (!o) return 'The lessons are still loading. Try again in a moment.'
  if (!(v.bpm >= 30 && v.bpm <= 240)) return 'Enter a tempo from 30 to 240.'
  if (v.bpm * Number(v.speed) > o.max_rate) return `Too fast to score at this speed. Use ${o.max_rate / Number(v.speed)} BPM or less.`
  if (varisaiSeconds(v, o) > o.max_seconds) return `Longer than ${o.max_seconds / 60} minutes. Choose a faster tempo or fewer times through.`
  return null
}

/** Which exercise a voice assessment uses, and its settings. */
export function VoiceAppFields({ app, onApp, voice, onVoice, varisai, onVarisai, options }: {
  app: VoiceApp; onApp: (a: VoiceApp) => void
  voice: VoiceSettingsInput; onVoice: (v: VoiceSettingsInput) => void
  varisai: VarisaiSettingsInput; onVarisai: (v: VarisaiSettingsInput) => void
  options: VoiceOptions | null
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Exercise">
        {APPS.map(({ key, label, hint, icon: Icon }) => (
          <button key={key} type="button" role="radio" aria-checked={app === key} onClick={() => onApp(key)}
            className={cn('flex cursor-pointer flex-col gap-1 rounded-lg border p-2.5 text-left transition-colors',
              app === key ? 'border-accent/60 bg-accent-soft ring-1 ring-accent/40' : 'border-border bg-muted hover:border-border-strong')}>
            <span className="flex items-center gap-2 text-sm font-semibold"><Icon className="size-4 shrink-0" />{label}</span>
            <span className="text-xs leading-snug text-muted-foreground">{hint}</span>
          </button>
        ))}
      </div>
      {!options ? <Skeleton className="h-56 rounded-lg" />
        : app === 'varisai' ? <VarisaiFields value={varisai} onChange={onVarisai} options={options} />
          : <VoiceSettingsFields value={voice} onChange={onVoice} options={options} />}
    </>
  )
}

function VarisaiFields({ value, onChange, options }: { value: VarisaiSettingsInput; onChange: (v: VarisaiSettingsInput) => void; options: VoiceOptions }) {
  const o = options.varisai
  const set = (patch: Partial<VarisaiSettingsInput>) => onChange({ ...value, ...patch })
  const allowed = value.student_can_change
  const lock = (k: VoiceSettingKey) => ({
    open: allowed.includes(k),
    onToggle: () => set({ student_can_change: allowed.includes(k) ? allowed.filter((x) => x !== k) : [...allowed, k] }),
  })
  const problem = varisaiProblem(value, o)
  const field = 'flex min-w-0 flex-col gap-1.5 text-xs font-semibold'

  return (
    <>
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted p-3">
        <div>
          <p className="text-sm font-semibold">Lesson</p>
          <p className="text-xs text-muted-foreground">The same for every student. These set how long the recording is.</p>
        </div>
        <Select value={value.lesson} onValueChange={(lesson) => {
          const raga = o.categories.flatMap((c) => c.lessons).find((l) => l.value === lesson)?.raga
          set({ lesson, raga: raga ?? DEFAULT_VARISAI.raga })
        }}>
          <SelectTrigger className="h-9 bg-card" aria-label="Lesson"><SelectValue /></SelectTrigger>
          <SelectContent>
            {o.categories.map((c) => (
              <SelectGroup key={c.name}>
                <SelectLabel>{c.name}</SelectLabel>
                {c.lessons.map((l) => <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>)}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
        <div className="grid grid-cols-2 gap-2.5">
          <div className={field}>Tempo (BPM)
            <Input type="number" min={30} max={240} value={value.bpm || ''} onChange={(e) => set({ bpm: Number(e.target.value) })} className="h-9 bg-card" aria-label="Tempo in BPM" />
          </div>
          <div className={field}>Speed<Choice label="Speed" value={value.speed} options={o.speeds} onChange={(speed) => set({ speed })} /></div>
          <div className={field}>Style<Choice label="Style" value={value.guru_mode} options={o.modes} onChange={(guru_mode) => set({ guru_mode })} /></div>
          <div className={field}>Times through
            <Choice label="Times through" value={String(value.times)} onChange={(t) => set({ times: Number(t) })}
              options={Array.from({ length: o.max_times }, (_, i) => ({ value: String(i + 1), label: i ? `${i + 1} times` : 'Once' }))} />
          </div>
          {value.guru_mode === 'guru_shishya' && (
            <div className={cn(field, 'col-span-2')}>Student repeats after<Choice label="Student repeats after" value={value.rep_unit} options={o.units} onChange={(rep_unit) => set({ rep_unit })} /></div>
          )}
        </div>
        {problem ? <p className="text-xs font-semibold text-destructive-text">{problem}</p>
          : value.guru_mode === 'guru_shishya' && <p className="text-xs text-muted-foreground">The flute plays each part first. Only the student’s repeat is scored.</p>}
      </div>
      <RecordingFields seconds={0} video={value.video} lengths={[]} onChange={({ video }) => video !== undefined && set({ video })}
        lengthNote={problem ? '—' : `${durationText(varisaiSeconds(value, o))}, set by the lesson`} />
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted p-3">
        <div>
          <p className="text-sm font-semibold">Singing settings</p>
          <p className="text-xs text-muted-foreground">
            <b className="text-destructive-text">Red</b> is locked to your choice. <b className="text-success-text">Green</b> starts with your choice, and students can change it. Volumes are always theirs.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" disabled={!allowed.length} onClick={() => set({ student_can_change: [] })}><Lock />Lock all</Button>
            <Button type="button" size="sm" variant="outline" disabled={allowed.length === ALL.length} onClick={() => set({ student_can_change: ALL })}><LockOpen />Let students change all</Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <Setting label="Raga" {...lock('raga')}><Choice label="Raga" value={value.raga} options={o.ragas} onChange={(raga) => set({ raga })} /></Setting>
          <Setting label="Key (pitch of Sa)" {...lock('key')}><Choice label="Key (pitch of Sa)" value={value.key} options={options.keys} onChange={(key) => set({ key })} /></Setting>
          <Setting label="Scoring strictness" {...lock('strictness')} hint={allowed.includes('strictness') ? 'Students can pick Gentle, which gives higher scores.' : 'How close counts as in tune.'}>
            <Choice label="Scoring strictness" value={value.strictness} options={options.strictness} onChange={(v) => set({ strictness: v as VarisaiSettingsInput['strictness'] })} />
          </Setting>
          <Setting label="Tanpura drone" {...lock('drone')}>
            <label className="flex h-9 cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={value.drone} onChange={(e) => set({ drone: e.target.checked })} className="size-4 accent-[var(--color-accent)]" />
              Play the tanpura
            </label>
          </Setting>
        </div>
      </div>
    </>
  )
}
