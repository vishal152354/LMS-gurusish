import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, BookOpen, Check, ChevronDown, Layers, Loader2, MessageCircleQuestion, PencilLine, RotateCcw, Trophy } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { useGuide, useTour } from '@/features/guide/guideContext'
import { cn } from '@/lib/utils'
import { apiError } from '@/services/http'
import { studentApi } from '@/services/studentApi'
import { useAppSelector } from '@/store'
import type { AnswerInput, PracticeQuestion, PrepBook, PrepMaterial, QuestionLogEntry } from '@/types/api'
import { AnswerBoard } from './AnswerBoard'
import { AnswerFeedback } from './AnswerFeedback'
import { FillBlankBoard } from './FillBlankBoard'
import { FlashcardDeck } from './FlashcardDeck'
import { MatchBoard } from './MatchBoard'
import { letterIndex } from './testNav'

type View = 'pick' | 'cards' | 'bank' | 'practice'
const COUNTS = [5, 10, 20]

/** Study the course book any time: tick lessons, then flashcards, questions with answers, or a practice test. */
export default function PreparationPage() {
  const student = useAppSelector((s) => s.auth.student)!
  const [books, setBooks] = useState<PrepBook[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [view, setView] = useState<View>('pick')
  const [count, setCount] = useState(10)
  useTour('student-prep', books !== null && books.length > 0)

  const load = useCallback(async () => {
    try {
      const b = await studentApi.prepLibrary(student.id)
      setBooks(b); setError(null)
      const there = new Set(b.flatMap((x) => x.modules.map((m) => m.id)))
      setPicked((p) => new Set([...p].filter((id) => there.has(id))))
    } catch (e) { setError(apiError(e)) }
  }, [student.id])
  useEffect(() => { load() }, [load])

  // New course material: its cards and questions arrive module by module
  const waiting = !!books?.some((b) => b.modules.some((m) => m.status === 'pending' || m.status === 'generating'))
  useEffect(() => {
    if (!waiting || view !== 'pick') return
    const t = window.setInterval(load, 15_000)
    return () => window.clearInterval(t)
  }, [waiting, view, load])

  // In book order, whatever order they were ticked in
  const chosen = useMemo(() => (books ?? []).flatMap((b) => b.modules).filter((m) => picked.has(m.id)), [books, picked])
  const ids = useMemo(() => chosen.map((m) => m.id), [chosen])
  const questions = chosen.reduce((n, m) => n + m.counts.questions, 0)

  const open = (v: View) => { setView(v); window.scrollTo({ top: 0 }) }
  const back = () => { open('pick'); void load() }
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n })
  const setAll = (b: PrepBook, on: boolean) => setPicked((p) => {
    const n = new Set(p)
    for (const m of b.modules) if (on) n.add(m.id); else n.delete(m.id)
    return n
  })

  if (view !== 'pick') {
    const names = chosen.length <= 2 ? chosen.map((m) => m.title).join(' and ') : `${chosen.length} lessons`
    return (
      <main className="mx-auto max-w-3xl px-4 py-8 animate-fade-up">
        <Button variant="ghost" size="sm" onClick={back} className="-ml-2 mb-3"><ArrowLeft />Choose lessons</Button>
        {view === 'practice'
          ? <Practice studentId={student.id} ids={ids} count={count} names={names} onBack={back} />
          : <Material studentId={student.id} ids={ids} names={names} show={view} />}
      </main>
    )
  }

  return (
    <>
    <main className="mx-auto max-w-5xl px-4 pb-44 pt-10 animate-fade-up sm:pb-32">
      <h1 className="font-display text-3xl font-semibold">Preparation</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        Tick the lessons you want to study. Use the flashcards and questions, or try a practice test, as often as you like. Nothing here is marked or sent to your teacher.
      </p>

      {error && (
        <Card className="mt-6 border-destructive/40"><CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="text-sm text-destructive-text">{error}</p><Button size="sm" variant="outline" onClick={load}>Try again</Button>
        </CardContent></Card>
      )}
      {!books && !error && <div className="mt-6 grid gap-3 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>}
      {books?.length === 0 && (
        <Card className="mt-6"><CardContent className="flex flex-col items-center gap-3 p-12 text-center">
          <BookOpen className="size-8 text-subtle-foreground" />
          <h2 className="text-lg font-semibold">Nothing to study yet</h2>
          <p className="max-w-sm text-sm text-muted-foreground">Lessons appear here as soon as your school adds its course book.</p>
        </CardContent></Card>
      )}

      {books?.map((b, bi) => {
        const all = b.modules.every((m) => picked.has(m.id))
        return (
          <section key={b.upload_id} className="mt-8" aria-label={b.title}>
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="truncate text-lg font-semibold">{b.title}</h2>
              <button type="button" onClick={() => setAll(b, !all)} className="shrink-0 cursor-pointer text-sm font-semibold text-accent hover:underline">
                {all ? 'Clear all' : 'Select all'}
              </button>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2" data-tour={bi === 0 ? 'prep-lessons' : undefined}>
              {b.modules.map((m) => {
                const on = picked.has(m.id)
                return (
                  <label key={m.id} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-accent',
                    on ? 'border-accent/60 bg-accent-soft' : 'border-border bg-card hover:border-border-strong')}>
                    <input type="checkbox" checked={on} onChange={() => toggle(m.id)} className="size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs text-muted-foreground">{m.label}</span>
                      <span className="block font-semibold leading-snug">{m.title}</span>
                      <span className="mt-1 block text-xs text-muted-foreground tabular">
                        {m.status === 'ready' ? `${m.counts.flashcards} flashcards · ${m.counts.qa + m.counts.questions} questions`
                          : m.status === 'failed' ? 'Not ready yet' : <span className="flex items-center gap-1.5"><Loader2 className="size-3 animate-spin" />Being prepared</span>}
                      </span>
                    </span>
                    {m.practice && <Badge variant={m.practice.best >= 70 ? 'success' : 'default'} className="shrink-0 tabular" title={`Practised ${m.practice.times} time${m.practice.times === 1 ? '' : 's'}, last ${m.practice.last}%`}>Best {m.practice.best}%</Badge>}
                  </label>
                )
              })}
            </div>
          </section>
        )
      })}

    </main>
      {/* outside <main>: its entrance animation would stop this from staying at the bottom of the screen */}
      {!!books?.length && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 backdrop-blur">
          {/* right padding keeps the buttons clear of Vini's */}
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 py-3 pl-4 pr-20 sm:pr-24 xl:pr-4" data-tour="prep-actions">
            <span className="w-full text-sm font-semibold sm:mr-auto sm:w-auto">
              {chosen.length ? `${chosen.length} lesson${chosen.length === 1 ? '' : 's'} ticked` : 'Tick at least one lesson'}
            </span>
            <Button variant="outline" disabled={!chosen.length} onClick={() => open('cards')}><Layers className="hidden sm:block" />Flashcards</Button>
            <Button variant="outline" disabled={!chosen.length} onClick={() => open('bank')}><MessageCircleQuestion className="hidden sm:block" />Question bank</Button>
            <span className="flex items-center gap-2">
              <Button disabled={!questions} onClick={() => open('practice')}><PencilLine />Practice test</Button>
              <select value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="Number of practice questions"
                className="h-9 cursor-pointer rounded-md border border-input bg-card px-2 text-sm">
                {COUNTS.map((c) => <option key={c} value={c}>{c} questions</option>)}
              </select>
            </span>
          </div>
        </div>
      )}
    </>
  )
}

function Material({ studentId, ids, names, show }: { studentId: string; ids: string[]; names: string; show: 'cards' | 'bank' }) {
  const [mods, setMods] = useState<PrepMaterial[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let stop = false
    studentApi.prepMaterial(studentId, ids).then((m) => { if (!stop) setMods(m) }).catch((e) => { if (!stop) setError(apiError(e)) })
    return () => { stop = true }
  }, [studentId, ids])
  const cards = useMemo(() => (mods ?? []).flatMap((m) => m.flashcards.map((c) => ({ ...c, source: m.name }))), [mods])

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">{show === 'cards' ? 'Flashcards' : 'Question bank'}</h1>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">{names}</p>
      {error && <p className="text-sm text-destructive-text">{error}</p>}
      {!mods && !error && <Skeleton className="h-64 rounded-xl" />}
      {mods && show === 'cards' && (cards.length ? <FlashcardDeck cards={cards} /> : <NotReady />)}
      {mods && show === 'bank' && (mods.some((m) => m.qa.length) ? <Bank mods={mods} /> : <NotReady />)}
    </>
  )
}

const NotReady = () => <p className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">These lessons are still being prepared. Try again in a few minutes.</p>

/** Questions with full answers. Answers stay hidden until asked for, so students can try first. */
function Bank({ mods }: { mods: PrepMaterial[] }) {
  const all = mods.flatMap((m) => m.qa.map((q) => q.id))
  const [shown, setShown] = useState<Set<string>>(() => new Set())
  const every = shown.size >= all.length
  const flip = (id: string) => setShown((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n })
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Say the answer aloud first, then check it.</p>
        <Button size="sm" variant="outline" onClick={() => setShown(new Set(every ? [] : all))}>{every ? 'Hide all answers' : 'Show all answers'}</Button>
      </div>
      {mods.filter((m) => m.qa.length).map((m) => (
        <section key={m.id}>
          <h2 className="mb-2 font-semibold">{m.name}</h2>
          <div className="divide-y divide-border rounded-xl border border-border bg-card">
            {m.qa.map((q) => {
              const on = shown.has(q.id)
              return (
                <div key={q.id}>
                  <button type="button" onClick={() => flip(q.id)} aria-expanded={on} className="flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left hover:bg-muted">
                    <span className="flex-1 font-medium">{q.question}</span>
                    <ChevronDown className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform', on && 'rotate-180')} />
                  </button>
                  {on && <p className="px-4 pb-4 text-sm leading-relaxed text-muted-foreground">{q.answer}</p>}
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

function Practice({ studentId, ids, count, names, onBack }: { studentId: string; ids: string[]; count: number; names: string; onBack: () => void }) {
  const guide = useGuide()
  const [paper, setPaper] = useState<PracticeQuestion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [at, setAt] = useState(0)
  const [marked, setMarked] = useState<QuestionLogEntry[]>([])      // one per question answered so far
  const [given, setGiven] = useState<AnswerInput>({})
  const [checking, setChecking] = useState(false)
  const [round, setRound] = useState(0)

  useEffect(() => {
    let stop = false
    studentApi.practice(studentId, ids, count).then((q) => { if (!stop) setPaper(q) }).catch((e) => { if (!stop) setError(apiError(e)) })
    return () => { stop = true }
  }, [studentId, ids, count, round])

  const again = () => { setPaper(null); setAt(0); setMarked([]); setGiven({}); setRound((r) => r + 1) }

  if (error) return <Card><CardContent className="flex flex-col gap-4 p-8 text-center"><p className="text-sm">{error}</p><Button variant="outline" onClick={onBack} className="self-center">Choose lessons</Button></CardContent></Card>
  if (!paper) return <Skeleton className="h-80 rounded-xl" />

  if (at >= paper.length) {
    const byModule = new Map<string, { name: string; got: number; of: number }>()
    paper.forEach((q, i) => {
      const r = byModule.get(q.module_id) ?? { name: q.module, got: 0, of: 0 }
      byModule.set(q.module_id, { ...r, got: r.got + marked[i].marks_awarded, of: r.of + 1 })
    })
    const got = marked.reduce((n, m) => n + m.marks_awarded, 0)
    const pct = Math.round((100 * got) / paper.length)
    return (
      <Card className="animate-fade-up"><CardContent className="flex flex-col gap-6 p-6 sm:p-8">
        <div className="flex items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><Trophy className="size-7" /></span>
          <div>
            <h1 className="font-display text-2xl font-semibold tabular">{pct}%</h1>
            <p className="text-sm text-muted-foreground tabular">{Math.round(got * 10) / 10} of {paper.length} right. This is practice, so it isn’t marked.</p>
          </div>
        </div>
        <ul className="flex flex-col gap-4">
          {[...byModule.values()].map((m) => (
            <li key={m.name}>
              <div className="mb-1.5 flex justify-between gap-3 text-sm"><span className="font-medium">{m.name}</span><span className="shrink-0 text-muted-foreground tabular">{Math.round(m.got * 10) / 10} / {m.of}</span></div>
              <Progress value={(100 * m.got) / m.of} aria-label={m.name} />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2"><Button onClick={again}><RotateCcw />Practise again</Button><Button variant="outline" onClick={onBack}>Choose lessons</Button></div>
      </CardContent></Card>
    )
  }

  const q = paper[at]
  const review = marked[at] ?? null

  async function submit(answer: AnswerInput) {
    if (checking || review) return
    setChecking(true); setGiven(answer)
    try { const r = await studentApi.practiceCheck(studentId, q, answer); setMarked((m) => [...m, r]) }
    catch (e) { toast.error('Could not check your answer', { description: apiError(e) }) }
    finally { setChecking(false) }
  }
  function next() {
    const last = at + 1 >= paper!.length
    setAt(at + 1); setGiven({}); window.scrollTo({ top: 0 })
    if (!last) return
    const scores = [...new Set(paper!.map((x) => x.module_id))].map((module_id) => {
      const mine = paper!.map((x, i) => ({ x, i })).filter(({ x }) => x.module_id === module_id)
      return { module_id, total: mine.length, correct: mine.reduce((n, { i }) => n + marked[i].marks_awarded, 0) }
    })
    studentApi.practiceFinish(studentId, scores).catch(() => toast.error('Your best score could not be saved'))
  }

  const locked = checking || !!review
  return (
    <>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold">Practice test</h1>
          <p className="truncate text-sm text-muted-foreground">{names}</p>
        </div>
        <span className="shrink-0 text-sm text-muted-foreground tabular">{at + 1} of {paper.length}</span>
      </div>
      <Progress value={(100 * (at + (review ? 1 : 0))) / paper.length} aria-label="Practice progress" className="mb-6" />
      <Card key={q.id}><CardContent className="p-6">
        <p className="text-xs text-muted-foreground">{q.module}</p>
        {q.type !== 'fill_blank' && <h2 className="mt-1.5 text-lg font-semibold leading-snug">{q.question}</h2>}
        <div className="mt-5">
          {q.type === 'mcq' && <AnswerBoard options={q.options} locked={locked} submitting={checking} submitLabel="Check answer" keyboardEnabled={!review && !guide.touring}
            initial={letterIndex(given.answer_text)} reveal={review && review.correct_index != null ? { correct: review.correct_index, chosen: review.selected_index ?? -1 } : null}
            onSubmit={(i) => submit({ answer_text: String.fromCharCode(65 + i) })} />}
          {q.type === 'fill_blank' && <FillBlankBoard question={q.question} locked={locked} submitting={checking} submitLabel="Check answer" initial={given.answer_text ?? ''} onChange={() => {}} onSubmit={(t) => submit({ answer_text: t })} />}
          {q.type === 'match' && <MatchBoard left={q.left} right={q.right} locked={locked} submitting={checking} submitLabel="Check answer" initial={given.match ?? null} onSubmit={(picks) => submit({ match: picks })} />}
        </div>
      </CardContent></Card>
      {review && <AnswerFeedback review={review} last={at + 1 >= paper.length} nextLabel={at + 1 >= paper.length ? 'See how I did' : undefined} onNext={next} />}
      {!review && <p className="mt-3 flex items-center gap-1.5 text-xs text-subtle-foreground"><Check className="size-3.5" />You’ll see the right answer after each question.</p>}
    </>
  )
}
