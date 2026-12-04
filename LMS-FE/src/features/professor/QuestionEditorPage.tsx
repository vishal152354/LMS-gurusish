import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, CircleCheck, Circle, ListChecks, Plus, Save, Shuffle, Trash2, Type, Undo2, X,
} from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { apiError } from '@/services/http'
import { professorApi } from '@/services/professorApi'
import type { EditableQuestion, EventQuestions, QuestionType } from '@/types/api'

const BLANK = '____'
const LETTER = (i: number) => String.fromCharCode(65 + i)
const TYPE_INFO: Record<QuestionType, { label: string; icon: typeof ListChecks }> = {
  mcq: { label: 'Multiple choice', icon: ListChecks },
  fill_blank: { label: 'Fill in the blank', icon: Type },
  match: { label: 'Match the following', icon: Shuffle },
}

type Draft = EditableQuestion & { key: string }
let nextKey = 0
const withKey = (q: EditableQuestion): Draft => ({ ...q, key: `q${nextKey++}` })
const strip = ({ key: _key, ...q }: Draft): EditableQuestion => q

function blankQuestion(type: QuestionType, marks: number): Draft {
  if (type === 'mcq') return withKey({ type, question: '', marks, options: ['', '', '', ''], correct_index: 0, explanation: '' })
  if (type === 'fill_blank') return withKey({ type, question: '', marks, answer: '', alternatives: [], explanation: '' })
  return withKey({ type, question: 'Match each item on the left with the right one.', marks, left: ['', '', '', ''], right: ['', '', '', ''], explanation: '' })
}

/** Same rules as the server, so problems show next to the question before saving. */
function problemOf(q: EditableQuestion): string | null {
  if (!(q.marks > 0 && q.marks <= 100)) return 'Marks must be between 0 and 100.'
  if (q.type === 'mcq') {
    const opts = (q.options ?? []).map((o) => o.trim())
    if (q.question.trim().length < 3) return 'Write the question.'
    if (opts.length < 2 || opts.some((o) => !o)) return 'Fill in every option (2 to 6).'
    if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) return 'Two options are the same.'
    if (q.correct_index == null || q.correct_index < 0 || q.correct_index >= opts.length) return 'Pick the correct option.'
  } else if (q.type === 'fill_blank') {
    const n = q.question.replace(/_{2,}/g, BLANK).split(BLANK).length - 1
    if (n !== 1) return `The sentence needs exactly one blank (${BLANK}).`
    if (!q.answer?.trim()) return 'Write the answer for the blank.'
  } else {
    const l = (q.left ?? []).map((x) => x.trim()), r = (q.right ?? []).map((x) => x.trim())
    if (l.length < 2 || l.some((x) => !x) || r.some((x) => !x)) return 'Fill in every pair (2 to 6).'
    if (new Set(l.map((x) => x.toLowerCase())).size !== l.length || new Set(r.map((x) => x.toLowerCase())).size !== r.length)
      return 'Two items in one column are the same.'
  }
  return null
}

const textareaCls = cn(
  'flex min-h-[72px] w-full resize-y rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-subtle-foreground transition-colors',
  'focus-visible:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25',
)

export default function QuestionEditorPage() {
  const { eventId = '' } = useParams()
  const [paper, setPaper] = useState<EventQuestions | null>(null)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [saved, setSaved] = useState('')          // JSON of the last saved paper, to detect unsaved edits
  const [saving, setSaving] = useState(false)
  const [showProblems, setShowProblems] = useState(false)
  const [loadError, setLoadError] = useState('')
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => { window.scrollTo({ top: 0 }) }, [])
  useEffect(() => {
    professorApi.questions(eventId).then((p) => {
      setPaper(p)
      setDrafts(p.questions.map(withKey))
      setSaved(JSON.stringify(p.questions))
    }).catch((e) => setLoadError(apiError(e)))
  }, [eventId])

  const current = useMemo(() => JSON.stringify(drafts.map(strip)), [drafts])
  const dirty = !!paper && current !== saved
  const problems = drafts.map(problemOf)
  const problemCount = problems.filter(Boolean).length
  const total = Math.round(drafts.reduce((s, q) => s + (Number(q.marks) || 0), 0) * 100) / 100

  // Warn before closing the tab with unsaved edits
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const update = (i: number, patch: Partial<EditableQuestion>) =>
    setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)))
  const move = (i: number, by: number) => setDrafts((ds) => {
    const j = i + by
    if (j < 0 || j >= ds.length) return ds
    const n = [...ds]; [n[i], n[j]] = [n[j], n[i]]; return n
  })
  const remove = (i: number) => setDrafts((ds) => ds.filter((_, j) => j !== i))
  const add = (type: QuestionType) => {
    const sameType = drafts.find((d) => d.type === type)
    setDrafts((ds) => [...ds, blankQuestion(type, sameType?.marks ?? (type === 'match' ? 4 : 1))])
    window.setTimeout(() => bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 50)
  }

  async function save() {
    if (problemCount) {
      setShowProblems(true)
      toast.error(`${problemCount} question${problemCount === 1 ? ' needs' : 's need'} fixing before saving`)
      document.querySelector('[data-problem="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    setSaving(true)
    try {
      const r = await professorApi.saveQuestions(eventId, drafts.map(strip))
      setSaved(current)
      toast.success('Questions saved', {
        description: `${r.num_questions} questions, ${r.total_marks} marks.` +
          (r.attempts_started ? ' Students who already started keep the version they began with.' : ''),
      })
    } catch (e) {
      toast.error('Could not save', { description: apiError(e) })
    } finally {
      setSaving(false)
    }
  }

  if (loadError) {
    return (
      <div className="animate-fade-up">
        <BackLink />
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">{loadError}</CardContent></Card>
      </div>
    )
  }

  return (
    <div className="animate-fade-up">
      <BackLink />
      <PageHeader
        title={paper ? `Questions · ${paper.title}` : 'Questions'}
        description="Check what the AI wrote and fix anything you like: wording, options, the correct answer, marks. You can also add, remove and reorder questions."
      />

      {paper && paper.attempts_started > 0 && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning-text">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            {paper.attempts_started} student{paper.attempts_started === 1 ? ' has' : 's have'} already started this test.
            Their attempts and marks stay as they are; your changes apply to students who start from now on.
          </span>
        </div>
      )}

      {!paper && [0, 1, 2].map((i) => <Skeleton key={i} className="mb-3 h-48 rounded-xl" />)}

      <div className="flex flex-col gap-4">
        {drafts.map((q, i) => (
          <QuestionCard key={q.key} index={i} count={drafts.length} q={q}
            problem={showProblems ? problems[i] : null}
            onChange={(p) => update(i, p)} onMove={(by) => move(i, by)} onRemove={() => remove(i)} />
        ))}
        <div ref={bottom} />
      </div>

      {paper && (
        <div className="mt-4">
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline"><Plus />Add question</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {(Object.keys(TYPE_INFO) as QuestionType[]).map((t) => {
                const I = TYPE_INFO[t].icon
                return <DropdownMenuItem key={t} onSelect={() => add(t)}><I className="size-4" />{TYPE_INFO[t].label}</DropdownMenuItem>
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {paper && (
        <div className="sticky bottom-3 z-30 mt-6 mr-16 rounded-xl border border-border bg-card/95 shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <p className="text-sm">
              <span className="font-semibold tabular">{drafts.length}</span> questions ·{' '}
              <span className="font-semibold tabular">{total}</span> marks
              {dirty && <span className="ml-2 text-warning-text">· unsaved changes</span>}
              {showProblems && problemCount > 0 && <span className="ml-2 text-destructive-text">· {problemCount} to fix</span>}
            </p>
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" disabled={!dirty || saving}
                onClick={() => { setDrafts((JSON.parse(saved) as EditableQuestion[]).map(withKey)); setShowProblems(false) }}>
                <Undo2 />Discard changes
              </Button>
              <Button onClick={save} loading={saving} disabled={!dirty || drafts.length === 0}><Save />Save questions</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function BackLink() {
  return (
    <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
      <Link to="/teacher/events"><ArrowLeft />All tests</Link>
    </Button>
  )
}

function QuestionCard({ q, index, count, problem, onChange, onMove, onRemove }: {
  q: Draft; index: number; count: number; problem: string | null
  onChange: (p: Partial<EditableQuestion>) => void; onMove: (by: number) => void; onRemove: () => void
}) {
  const info = TYPE_INFO[q.type]
  const Icon = info.icon
  return (
    <Card data-problem={!!problem} className={cn(problem && 'border-destructive/50')}>
      <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">Question {index + 1}</span>
          <Badge variant="accent"><Icon className="size-3" />{info.label}</Badge>
          <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            Marks
            <Input type="number" min={0.5} max={100} step={0.5} value={q.marks}
              onChange={(e) => onChange({ marks: e.target.value === '' ? 0 : Number(e.target.value) })}
              className="h-8 w-20" aria-label={`Marks for question ${index + 1}`} />
          </label>
          <div className="flex">
            <IconBtn label="Move up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp /></IconBtn>
            <IconBtn label="Move down" disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown /></IconBtn>
            <IconBtn label="Delete question" disabled={count === 1} onClick={onRemove} danger><Trash2 /></IconBtn>
          </div>
        </div>

        {q.type === 'mcq' && <McqFields q={q} onChange={onChange} />}
        {q.type === 'fill_blank' && <FillFields q={q} onChange={onChange} />}
        {q.type === 'match' && <MatchFields q={q} onChange={onChange} />}

        <div>
          <FieldLabel>Explanation <span className="font-normal text-subtle-foreground">(shown with the answer)</span></FieldLabel>
          <Input value={q.explanation ?? ''} onChange={(e) => onChange({ explanation: e.target.value })}
            placeholder="Why the answer is right (optional)" />
        </div>

        {problem && <p className="flex items-center gap-1.5 text-sm text-destructive-text"><AlertTriangle className="size-4" />{problem}</p>}
      </CardContent>
    </Card>
  )
}

function McqFields({ q, onChange }: { q: EditableQuestion; onChange: (p: Partial<EditableQuestion>) => void }) {
  const opts = q.options ?? []
  const setOpt = (i: number, v: string) => onChange({ options: opts.map((o, j) => (j === i ? v : o)) })
  const removeOpt = (i: number) => {
    const ci = q.correct_index ?? 0
    onChange({ options: opts.filter((_, j) => j !== i), correct_index: i === ci ? 0 : i < ci ? ci - 1 : ci })
  }
  return (
    <>
      <div>
        <FieldLabel>Question</FieldLabel>
        <textarea className={textareaCls} value={q.question} onChange={(e) => onChange({ question: e.target.value })} placeholder="Write the question" />
      </div>
      <div>
        <FieldLabel>Options <span className="font-normal text-subtle-foreground">— click the circle to mark the correct one</span></FieldLabel>
        <div className="flex flex-col gap-2">
          {opts.map((o, i) => {
            const correct = q.correct_index === i
            return (
              <div key={i} className="flex items-center gap-2">
                <button type="button" onClick={() => onChange({ correct_index: i })}
                  className={cn('flex size-8 shrink-0 items-center justify-center rounded-full transition-colors',
                    correct ? 'text-success-text' : 'text-subtle-foreground hover:text-foreground')}
                  aria-label={`Mark option ${LETTER(i)} as correct`} aria-pressed={correct}>
                  {correct ? <CircleCheck className="size-5" /> : <Circle className="size-5" />}
                </button>
                <span className="w-4 text-xs font-semibold text-muted-foreground">{LETTER(i)}</span>
                <Input value={o} onChange={(e) => setOpt(i, e.target.value)} placeholder={`Option ${LETTER(i)}`}
                  className={cn(correct && 'border-success/50 bg-success-soft/40')} />
                <IconBtn label={`Remove option ${LETTER(i)}`} disabled={opts.length <= 2} onClick={() => removeOpt(i)}><X /></IconBtn>
              </div>
            )
          })}
        </div>
        {opts.length < 6 && (
          <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => onChange({ options: [...opts, ''] })}><Plus />Add option</Button>
        )}
      </div>
    </>
  )
}

function FillFields({ q, onChange }: { q: EditableQuestion; onChange: (p: Partial<EditableQuestion>) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [alts, setAlts] = useState((q.alternatives ?? []).join(', '))
  const insertBlank = () => {
    const el = ref.current
    const s = q.question.replace(/_{2,}/g, '')
    const at = el ? Math.min(el.selectionStart, s.length) : s.length
    onChange({ question: s.slice(0, at) + BLANK + s.slice(at) })
  }
  return (
    <>
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <FieldLabel className="mb-0">Sentence <span className="font-normal text-subtle-foreground">— put {BLANK} where the blank goes</span></FieldLabel>
          <Button type="button" variant="outline" size="sm" onClick={insertBlank}>Insert blank</Button>
        </div>
        <textarea ref={ref} className={textareaCls} value={q.question} onChange={(e) => onChange({ question: e.target.value })}
          placeholder={`e.g. A rheostat is used to vary the ${BLANK} in a circuit.`} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <FieldLabel>Answer</FieldLabel>
          <Input value={q.answer ?? ''} onChange={(e) => onChange({ answer: e.target.value })} placeholder="The word that fills the blank"
            className="border-success/50 bg-success-soft/40" />
        </div>
        <div>
          <FieldLabel>Also accept <span className="font-normal text-subtle-foreground">(comma separated)</span></FieldLabel>
          <Input value={alts} placeholder="e.g. 70%, seventy percent"
            onChange={(e) => { setAlts(e.target.value); onChange({ alternatives: e.target.value.split(',').map((a) => a.trim()).filter(Boolean) }) }} />
        </div>
      </div>
      <p className="-mt-2 text-xs text-subtle-foreground">Small typos and capital letters are forgiven automatically.</p>
    </>
  )
}

function MatchFields({ q, onChange }: { q: EditableQuestion; onChange: (p: Partial<EditableQuestion>) => void }) {
  const left = q.left ?? [], right = q.right ?? []
  const set = (side: 'left' | 'right', i: number, v: string) =>
    onChange({ [side]: (side === 'left' ? left : right).map((x, j) => (j === i ? v : x)) })
  return (
    <>
      <div>
        <FieldLabel>Instruction</FieldLabel>
        <Input value={q.question} onChange={(e) => onChange({ question: e.target.value })} placeholder="Match each term with its meaning." />
      </div>
      <div>
        <FieldLabel>Pairs <span className="font-normal text-subtle-foreground">— write each item next to its correct match; students see the right column shuffled</span></FieldLabel>
        <div className="flex flex-col gap-2">
          {left.map((l, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-4 text-xs font-semibold text-muted-foreground">{i + 1}</span>
              <Input value={l} onChange={(e) => set('left', i, e.target.value)} placeholder="Term" />
              <span className="text-subtle-foreground">→</span>
              <Input value={right[i] ?? ''} onChange={(e) => set('right', i, e.target.value)} placeholder="Its match" />
              <IconBtn label={`Remove pair ${i + 1}`} disabled={left.length <= 2}
                onClick={() => onChange({ left: left.filter((_, j) => j !== i), right: right.filter((_, j) => j !== i) })}><X /></IconBtn>
            </div>
          ))}
        </div>
        {left.length < 6 && (
          <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => onChange({ left: [...left, ''], right: [...right, ''] })}><Plus />Add pair</Button>
        )}
      </div>
    </>
  )
}

function FieldLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn('mb-1.5 text-xs font-semibold text-muted-foreground', className)}>{children}</p>
}

function IconBtn({ label, onClick, disabled, danger, children }: {
  label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" size="icon" variant="ghost" className={cn('size-8', danger && 'hover:text-destructive-text')}
          onClick={onClick} disabled={disabled} aria-label={label}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
