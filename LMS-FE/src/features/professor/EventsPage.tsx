import { useCallback, useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import moment from 'moment'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { BarChart3, CalendarDays, Check, ClipboardCheck, Disc3, GraduationCap, ListChecks, Mic, Minus, PencilLine, PenLine, Plus, Shuffle, Sparkles, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { GEN_STEPS, generationLabel, useGenerationProgress } from '@/hooks/useGenerationProgress'
import { useTour } from '@/features/guide/guideContext'
import { cn, durationText, uuid } from '@/lib/utils'
import { apiError } from '@/services/http'
import { professorApi } from '@/services/professorApi'
import type { ContentItem, EventSummary, QuestionType, TestMode, VarisaiSettingsInput, VoiceApp, VoiceOptions, VoiceSettingsInput } from '@/types/api'
import { voiceAppName, VoiceSettingsChips } from '@/components/VoiceResultDetails'
import { RecordingFields, SONG_LENGTHS } from './RecordingFields'
import { DEFAULT_VARISAI, varisaiProblem, VoiceAppFields } from './VoiceAppFields'
import { DEFAULT_VOICE, voiceSettingsValid } from './VoiceSettingsFields'

const count = z.coerce.number().int().min(0).max(30)
const mark = z.coerce.number().int('Whole numbers only').min(1, 'At least 1 mark').max(100, 'At most 100 marks')
const schema = z.object({
  title: z.string().trim().min(3, 'Give the test a title').max(120),
  mode: z.enum(['unguided', 'guided', 'voice', 'song']),
  upload_ids: z.array(z.string()).max(10, 'Choose at most 10 content items'),
  types: z.object({ mcq: count, fill_blank: count, match: count }),
  marks: z.object({ mcq: mark, fill_blank: mark, match: mark }),
  event_date: z.date(),
}).superRefine((v, ctx) => {
  if (v.mode === 'voice' || v.mode === 'song') return   // singing tests have no content or questions
  if (!v.upload_ids.length) ctx.addIssue({ code: 'custom', path: ['upload_ids'], message: 'Tick at least one content item' })
  const n = v.types.mcq + v.types.fill_blank + v.types.match
  if (n < 1) ctx.addIssue({ code: 'custom', path: ['types'], message: 'Choose at least one question' })
  if (n > 50) ctx.addIssue({ code: 'custom', path: ['types'], message: 'At most 50 questions in total' })
})

const TYPE_CARDS: { key: QuestionType; label: string; hint: string; icon: typeof ListChecks }[] = [
  { key: 'mcq', label: 'Multiple choice', hint: 'Pick the right option', icon: ListChecks },
  { key: 'fill_blank', label: 'Fill in the blanks', hint: 'Type the missing term', icon: PenLine },
  { key: 'match', label: 'Match the following', hint: 'Pair 4 items correctly', icon: Shuffle },
]
const MODES: { key: TestMode; label: string; hint: string; icon: typeof ListChecks }[] = [
  { key: 'unguided', label: 'Unguided', hint: 'Exam. Answers and score only at the end.', icon: ClipboardCheck },
  { key: 'guided', label: 'Guided', hint: 'Practice. Flashcards first, then the answer after every question.', icon: GraduationCap },
  { key: 'voice', label: 'Voice assessment', hint: 'Students sing the Swarasthana Exercise or a Varisai Studio lesson. You get the voice-match score (out of 100) and the recording.', icon: Mic },
  { key: 'song', label: 'Song recording', hint: 'Students record a song in the music recorder. You get the score (out of 100) and the recording.', icon: Disc3 },
]
const SHORT: Record<QuestionType, string> = { mcq: 'MCQ', fill_blank: 'fill-in', match: 'match' }
type FormValues = z.infer<typeof schema>

export default function EventsPage() {
  const [events, setEvents] = useState<EventSummary[] | null>(null)
  useTour('prof-events', events !== null)
  const [content, setContent] = useState<ContentItem[]>([])
  const [toDelete, setToDelete] = useState<EventSummary | null>(null)

  const load = useCallback(async () => {
    try {
      const [ev, c] = await Promise.all([professorApi.listEvents(), professorApi.listContent()])
      setEvents(ev); setContent(c)
    } catch (e) { toast.error(apiError(e)) }
  }, [])
  useEffect(() => { load() }, [load])

  async function remove(ev: EventSummary) {
    try {
      await professorApi.deleteEvent(ev.event_id)
      setEvents((xs) => xs?.filter((x) => x.event_id !== ev.event_id) ?? null)
      toast.success('Event deleted')
    } catch (e) { toast.error(apiError(e)) }
  }

  return (
    <div className="animate-fade-up">
      <PageHeader title="Events" description="Create a test from the content library. The question paper is generated once, now, so every student gets the same paper." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <CreateEventCard content={content.filter((c) => c.okf_ready)} onCreated={load} />

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Your events</h2>
          <div className="flex flex-col gap-3">
            {!events && [0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
            {events?.length === 0 && <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No events yet. Create your first test on the left.</CardContent></Card>}
            {events?.map((ev) => (
              <Card key={ev.event_id} className="transition-colors hover:border-border-strong">
                <CardContent className="flex flex-col gap-3 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-lg font-semibold">{ev.title}</h3>
                      <p className="truncate text-sm text-muted-foreground">
                        {ev.mode === 'song' ? `Song recording${ev.song?.song ? ` · ${ev.song.song}` : ''}${ev.song?.duration_s ? ` · ${durationText(ev.song.duration_s)} · ${ev.song.video ? 'camera required' : 'no camera'}` : ''} · out of 100` : ev.mode === 'voice'
                          ? `Voice assessment · ${voiceAppName(ev.voice)} · out of 100`
                          : `${ev.num_questions} questions · ${ev.total_marks ?? ev.num_questions * ev.marks_per_question} marks · ${ev.content_name}`}
                      </p>
                      {ev.mode === 'voice' && ev.voice && <VoiceSettingsChips settings={ev.voice} className="mt-1.5" />}
                      {ev.question_types && ev.mode !== 'voice' && ev.mode !== 'song' && (
                        <p className="mt-0.5 text-xs text-subtle-foreground">
                          {(Object.keys(SHORT) as QuestionType[]).filter((k) => ev.question_types![k])
                            .map((k) => `${ev.question_types![k]} ${SHORT[k]} × ${ev.type_marks?.[k] ?? ev.marks_per_question}`).join(' · ')}
                        </p>
                      )}
                    </div>
                    <Button size="icon" variant="ghost" className="hover:text-destructive-text" onClick={() => setToDelete(ev)} aria-label={`Delete ${ev.title}`}><Trash2 /></Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={ev.mode === 'unguided' || !ev.mode ? 'default' : 'accent'}>
                      {ev.mode === 'voice' ? <><Mic className="size-3" />Voice assessment</>
                        : ev.mode === 'song' ? <><Disc3 className="size-3" />Song recording</>
                        : ev.mode === 'guided' ? <><GraduationCap className="size-3" />Guided</> : <><ClipboardCheck className="size-3" />Unguided</>}
                    </Badge>
                    <Badge><CalendarDays className="size-3" />{moment(ev.event_date).format('D MMM YYYY')}</Badge>
                    <Badge variant={ev.roster_count ? 'accent' : 'warning'}><Users className="size-3" />{ev.roster_count} in roster</Badge>
                    <Badge variant={ev.completed ? 'success' : 'default'}><Check className="size-3" />{ev.completed} completed</Badge>
                    <div className="ml-auto flex gap-1">
                      {ev.mode !== 'voice' && ev.mode !== 'song' && (
                        <Button asChild size="sm" variant="ghost"><Link to={`/teacher/events/${ev.event_id}/questions`}><PencilLine />Questions</Link></Button>
                      )}
                      <Button asChild size="sm" variant="ghost"><Link to={`/teacher/roster?event=${ev.event_id}`}><Users />Roster</Link></Button>
                      <Button asChild size="sm" variant="ghost"><Link to={`/teacher/results?event=${ev.event_id}`}><BarChart3 />Results</Link></Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      </div>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete “{toDelete?.title}”?</AlertDialogTitle>
          <AlertDialogDescription>Its roster, question paper, student results and recordings are removed. This can’t be undone.</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => toDelete && remove(toDelete)}>Delete event</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function CreateEventCard({ content, onCreated }: { content: ContentItem[]; onCreated: () => void }) {
  const navigate = useNavigate()
  const [progressId, setProgressId] = useState<string | null>(null)
  const [visible, setVisible] = useState(false)
  const progress = useGenerationProgress(progressId)
  const form = useForm<z.input<typeof schema>, unknown, FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: '', mode: 'unguided', upload_ids: [], types: { mcq: 5, fill_blank: 3, match: 2 }, marks: { mcq: 1, fill_blank: 1, match: 4 }, event_date: new Date(),
    },
  })
  // "Use in a test" on the Content page links here with ?content=<id>
  const [params] = useSearchParams()
  const preselect = params.get('content')
  useEffect(() => {
    if (preselect && content.some((c) => c.upload_id === preselect) && !form.getValues('upload_ids').includes(preselect)) {
      form.setValue('upload_ids', [...form.getValues('upload_ids'), preselect])
    }
  }, [preselect, content, form])

  const [voice, setVoice] = useState<VoiceSettingsInput>(DEFAULT_VOICE)
  const [varisai, setVarisai] = useState<VarisaiSettingsInput>(DEFAULT_VARISAI)
  const [app, setApp] = useState<VoiceApp>('swarasthana')
  const [voiceOptions, setVoiceOptions] = useState<VoiceOptions | null>(null)
  const [song, setSong] = useState<{ song: string; instructions: string; duration_s: number; video: boolean }>({ song: '', instructions: '', duration_s: 120, video: true })
  const isSong = form.watch('mode') === 'song'
  const isVoice = form.watch('mode') === 'voice'
  useEffect(() => {
    if (isVoice && !voiceOptions) professorApi.voiceOptions().then(setVoiceOptions).catch((e) => toast.error(apiError(e)))
  }, [isVoice, voiceOptions])
  const sung = isSong || isVoice            // no content, questions or marks to choose
  const types = form.watch('types')
  const marks = form.watch('marks')
  const keys = Object.keys(SHORT) as QuestionType[]
  const n = keys.reduce((a, k) => a + (Number(types[k]) || 0), 0)
  const total = keys.reduce((a, k) => a + (Number(types[k]) || 0) * (Number(marks[k]) || 0), 0)
  const busy = form.formState.isSubmitting

  async function onSubmit(v: FormValues) {
    if (v.mode === 'voice') {
      const problem = app === 'varisai' ? varisaiProblem(varisai, voiceOptions?.varisai) : voiceSettingsValid(voice) ? null : 'Enter a tempo from 30 to 240 BPM.'
      if (problem) return toast.error(problem)
      try {
        await professorApi.createEvent({ title: v.title, mode: 'voice', voice: app === 'varisai' ? varisai : voice, event_date: moment(v.event_date).format('YYYY-MM-DD') })
        toast.success('Voice assessment created', { description: 'Add a roster to assign students. Scores are out of 100.' })
        form.reset({ ...v, title: '' })
        onCreated()
      } catch (e) { toast.error('Could not create the voice assessment', { description: apiError(e) }) }
      return
    }
    if (v.mode === 'song') {
      try {
        await professorApi.createEvent({ title: v.title, mode: 'song', song, event_date: moment(v.event_date).format('YYYY-MM-DD') })
        toast.success('Song recording test created', { description: 'Add a roster to assign students. Scores are out of 100.' })
        form.reset({ ...v, title: '' })
        setSong((s) => ({ ...s, song: '', instructions: '' }))
        onCreated()
      } catch (e) { toast.error('Could not create the test', { description: apiError(e) }) }
      return
    }
    const pid = uuid()
    setProgressId(pid); setVisible(true)
    try {
      const r = await professorApi.createEvent({
        upload_ids: v.upload_ids, title: v.title, mode: v.mode, question_types: v.types,
        type_marks: v.marks, marks_per_question: v.marks.mcq, event_date: moment(v.event_date).format('YYYY-MM-DD'), progress_id: pid,
      })
      progress.finish()
      const short = (Object.keys(SHORT) as QuestionType[]).filter((k) => r.requested[k] > r.question_types[k])
      if (short.length) {
        toast.warning('Test created with fewer questions', {
          description: `The AI could only write ${short.map((k) => `${r.question_types[k]} of ${r.requested[k]} ${SHORT[k]}`).join(', ')} from this content.`,
        })
      } else {
        toast.success(`${v.mode === 'guided' ? 'Guided' : 'Unguided'} test created`, {
          description: `${r.num_questions} questions, ${r.total_marks} marks.${v.mode === 'guided' ? ' Flashcards are being prepared in the background.' : ''} Add a roster to assign students.`,
          action: { label: 'Review questions', onClick: () => navigate(`/teacher/events/${r.event_id}/questions`) },
        })
      }
      if (r.reused_from_earlier) {
        toast.info(`${r.reused_from_earlier} question${r.reused_from_earlier === 1 ? '' : 's'} overlap earlier tests on this content`, {
          description: 'No question repeats within this test, but this content has few fresh facts left. Tick more content, or ask your admin to add material, for all-new questions.',
        })
      }
      form.reset({ ...v, title: '' })
      onCreated()
      window.setTimeout(() => setVisible(false), 2500)
    } catch (e) {
      progress.fail()
      toast.error('Could not create the test', { description: apiError(e) })
    }
  }

  const activeIdx = GEN_STEPS.findIndex((s) => s.stage === progress.stage)

  return (
    <Card className="h-fit lg:sticky lg:top-36" data-tour="event-form">
      <CardHeader><CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-accent" />Create a test</CardTitle></CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
            <FormField control={form.control} name="title" render={({ field }) => (
              <FormItem><FormLabel>Title</FormLabel><FormControl><Input placeholder="e.g. Unit 2 — Sarali Varisai" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="mode" render={({ field }) => (
              <FormItem>
                <FormLabel>Test mode</FormLabel>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Test mode">
                  {MODES.map(({ key, label, hint, icon: Icon }) => {
                    const on = field.value === key
                    return (
                      <button key={key} type="button" role="radio" aria-checked={on} onClick={() => field.onChange(key)}
                        className={cn('flex cursor-pointer flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors', (key === 'voice' || key === 'song') && 'col-span-2',
                          on ? 'border-accent/60 bg-accent-soft ring-1 ring-accent/40' : 'border-border bg-muted hover:border-border-strong')}>
                        <span className="flex items-center gap-2 text-sm font-semibold">
                          <span className={cn('flex size-7 items-center justify-center rounded-md', on ? 'bg-accent text-accent-foreground' : 'bg-card-strong text-muted-foreground')}>
                            <Icon className="size-4" />
                          </span>
                          {label}
                          {on && <Check className="ml-auto size-4 text-accent" />}
                        </span>
                        <span className="text-xs leading-snug text-muted-foreground">{hint}</span>
                      </button>
                    )
                  })}
                </div>
                <FormMessage />
              </FormItem>
            )} />
            {isVoice && (
              <div className="rounded-lg border border-accent/30 bg-accent-soft/50 p-3 text-sm">
                <p className="font-semibold">How a voice assessment works</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Rostered students press <b>Start voice assessment</b> in Pariksha and go straight to the exercise you choose, set up with the settings below. You decide which settings they can change. They record once and press Submit. The score (out of 100) and the recording
                  appear in your Results under the <b>Voice assessment</b> category.
                </p>
              </div>
            )}
            {isSong && (
              <div className="flex flex-col gap-3 rounded-lg border border-accent/30 bg-accent-soft/50 p-3">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Each student submits one recording. Pariksha scores how well the notes are in tune; in Results you can play it and change the score.
                </p>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="song-name">Song to sing <span className="font-normal text-subtle-foreground">(optional)</span></Label>
                  <Input id="song-name" value={song.song} maxLength={120} placeholder="e.g. Vara Veena" onChange={(e) => setSong((s) => ({ ...s, song: e.target.value }))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="song-notes">Instructions <span className="font-normal text-subtle-foreground">(optional)</span></Label>
                  <Input id="song-notes" value={song.instructions} maxLength={500} placeholder="e.g. Sing the first two lines, twice" onChange={(e) => setSong((s) => ({ ...s, instructions: e.target.value }))} />
                </div>
              </div>
            )}
            {isSong && <RecordingFields seconds={song.duration_s} video={song.video} lengths={SONG_LENGTHS} onChange={(p) => setSong((s) => ({ ...s, ...p }))} />}
            {isVoice && <VoiceAppFields app={app} onApp={setApp} voice={voice} onVoice={setVoice} varisai={varisai} onVarisai={setVarisai} options={voiceOptions} />}
            {!sung && <FormField control={form.control} name="upload_ids" render={({ field }) => {
              const picked = new Set(field.value)
              const toggle = (id: string) => field.onChange(picked.has(id) ? field.value.filter((x) => x !== id) : [...field.value, id])
              return (
                <FormItem>
                  <div className="flex items-baseline justify-between gap-2">
                    <FormLabel>Content</FormLabel>
                    {content.length > 1 && (
                      <button type="button" className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                        onClick={() => field.onChange(picked.size === content.length ? [] : content.map((c) => c.upload_id))}>
                        {picked.size === content.length ? 'Clear all' : 'Select all'}
                      </button>
                    )}
                  </div>
                  {content.length ? (
                    <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-lg border border-border bg-muted p-1.5" role="group" aria-label="Content to build the test from">
                      {content.map((c) => {
                        const on = picked.has(c.upload_id)
                        return (
                          <label key={c.upload_id}
                            className={cn('flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 text-sm transition-colors',
                              on ? 'border-accent/50 bg-accent-soft font-semibold' : 'border-transparent bg-card hover:border-border-strong')}>
                            <input type="checkbox" checked={on} onChange={() => toggle(c.upload_id)}
                              className="size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]" />
                            <span className="min-w-0 flex-1 truncate">{c.display_name}</span>
                          </label>
                        )
                      })}
                    </div>
                  ) : (
                    <FormDescription>No content is ready yet. Your admin uploads course material — it appears here once it’s Ready.</FormDescription>
                  )}
                  {picked.size > 1 && <FormDescription>Questions are spread across all {picked.size} items.</FormDescription>}
                  <FormMessage />
                </FormItem>
              )
            }} />}
            {!sung && <FormField control={form.control} name="types" render={({ field }) => (
              <FormItem data-tour="question-types">
                <FormLabel>Question types and marks</FormLabel>
                <div className="flex flex-col gap-2">
                  {TYPE_CARDS.map(({ key, label, hint, icon: Icon }) => {
                    const value = Number(field.value[key]) || 0
                    const set = (v: number) => field.onChange({ ...field.value, [key]: Math.max(0, Math.min(30, v)) })
                    const each = Number(marks[key]) || 0
                    const setEach = (v: number) =>
                      form.setValue(`marks.${key}`, Math.max(1, Math.min(100, v)), { shouldValidate: true, shouldDirty: true })
                    return (
                      <div key={key} className={cn('rounded-lg border px-3 py-2.5 transition-colors',
                        value ? 'border-accent/50 bg-accent-soft/50' : 'border-border bg-muted')}>
                        <div className="flex items-center gap-3">
                          <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', value ? 'bg-accent text-accent-foreground' : 'bg-card-strong text-muted-foreground')}>
                            <Icon className="size-4" />
                          </span>
                          <div className="min-w-0 flex-1 leading-tight">
                            <div className="text-sm font-semibold">{label}</div>
                            <div className="text-xs text-muted-foreground">{hint}</div>
                          </div>
                          <Stepper value={value} min={0} max={30} onChange={set} label={`Number of ${label} questions`} />
                        </div>
                        {value > 0 && (
                          <div className="mt-2 flex items-center gap-3 border-t border-accent/20 pt-2" data-tour={key === 'mcq' ? 'type-marks' : undefined}>
                            <span className="w-9 shrink-0" />
                            <div className="min-w-0 flex-1 leading-tight">
                              <div className="text-xs font-semibold">Marks each</div>
                              <div className="text-[11px] text-muted-foreground tabular">{value * each} marks in total</div>
                            </div>
                            <Stepper value={each} min={1} max={100} onChange={setEach} label={`Marks for each ${label} question`} />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
                <FormDescription>Match questions give part of their marks for each correct pair.</FormDescription>
                <FormMessage />
              </FormItem>
            )} />}
            <FormField control={form.control} name="event_date" render={({ field }) => (
              <FormItem>
                <FormLabel>Test date</FormLabel>
                <Popover>
                  <PopoverTrigger asChild>
                    <FormControl>
                      <Button type="button" variant="outline" className="h-10 justify-start rounded-md font-normal">
                        <CalendarDays className="text-muted-foreground" />{moment(field.value).format('ddd, D MMM YYYY')}
                      </Button>
                    </FormControl>
                  </PopoverTrigger>
                  <PopoverContent><Calendar mode="single" selected={field.value} onSelect={(d) => d && field.onChange(d)} disabled={{ before: moment().startOf('day').toDate() }} /></PopoverContent>
                </Popover>
                <FormDescription>Rostered students can take the test any time once it’s created.</FormDescription>
              </FormItem>
            )} />
            <div className="flex items-center justify-between rounded-md border border-border bg-muted px-3 py-2.5 text-sm">
              <span className="text-muted-foreground">{isSong ? 'Song score · total marks' : isVoice ? 'Voice-match score · total marks' : `${n} question${n === 1 ? '' : 's'} · total marks`}</span>
              <span className="font-semibold tabular">{sung ? 100 : total || '—'}</span>
            </div>

            {visible && (
              <div className="rounded-lg border border-border bg-muted p-4" aria-live="polite">
                <div className="mb-2.5 flex justify-between gap-3 text-sm">
                  <span className={cn(progress.stage === 'failed' && 'text-destructive-text', progress.stage === 'done' && 'text-success-text')}>
                    {generationLabel(progress.stage, progress.attempt, n, progress.batches.done, progress.batches.total)}
                  </span>
                  <span className="font-semibold text-muted-foreground tabular">{Math.floor(progress.pct)}%</span>
                </div>
                <Progress value={progress.pct} shimmer={progress.stage !== 'done' && progress.stage !== 'failed'}
                  indicatorClassName={cn(progress.stage === 'done' && 'from-success to-success', progress.stage === 'failed' && 'from-destructive to-destructive')}
                  aria-label="Question generation progress" />
                <ol className="mt-2.5 flex justify-between text-[11px] text-muted-foreground">
                  {GEN_STEPS.map((s, i) => {
                    const complete = progress.stage === 'done' || (activeIdx > i)
                    return (
                      <li key={s.stage} className={cn('flex items-center gap-1', i === activeIdx && 'font-semibold text-accent', complete && 'text-foreground')}>
                        {complete && <Check className="size-3 text-success" />}{s.label}
                      </li>
                    )
                  })}
                </ol>
              </div>
            )}

            <Button type="submit" size="lg" loading={busy} disabled={!sung && !content.length} data-tour="create-test">
              {isSong ? 'Create song recording test' : isVoice ? 'Create voice assessment' : busy ? 'Generating questions…' : 'Create test'}
            </Button>
            {!sung && <p className="text-xs text-subtle-foreground">Questions are written in parallel batches from the knowledge graph — usually under 30 seconds.</p>}
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}

function Stepper({ value, min, max, onChange, label }: {
  value: number; min: number; max: number; onChange: (v: number) => void; label: string
}) {
  return (
    <div className="flex items-center gap-1">
      <Button type="button" size="icon" variant="ghost" className="size-8" onClick={() => onChange(value - 1)} disabled={value <= min} aria-label={`Decrease ${label}`}><Minus /></Button>
      <input value={value} inputMode="numeric" aria-label={label}
        onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || min)}
        className="w-10 rounded-md border border-input bg-card py-1 text-center text-sm font-semibold tabular outline-none focus:border-accent" />
      <Button type="button" size="icon" variant="ghost" className="size-8" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`Increase ${label}`}><Plus /></Button>
    </div>
  )
}
