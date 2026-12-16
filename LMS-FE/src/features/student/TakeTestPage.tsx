import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  AlertTriangle, BookOpen, ChevronLeft, ChevronRight, Eraser, Flag, GraduationCap, ListChecks, Loader2, Maximize, PenLine, Send,
  Shuffle, ShieldAlert, Timer,
} from 'lucide-react'
import { toast } from 'sonner'
import { Brand } from '@/components/Brand'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { useGuide, useTour } from '@/features/guide/guideContext'
import { cn } from '@/lib/utils'
import { Elephant } from '@/features/guide/Elephant'
import { exitFullscreen, useIntegrityGuard } from '@/hooks/useIntegrityGuard'
import { apiError } from '@/services/http'
import { studentApi } from '@/services/studentApi'
import { useAppDispatch, useAppSelector } from '@/store'
import { resultSaved } from '@/store/resultsSlice'
import type { AnswerInput, FlashcardDeck as Deck, QuestionLogEntry, QuestionView, SaveAnswerInput, StartTestResponse, StudentTest } from '@/types/api'
import { AnswerBoard } from './AnswerBoard'
import { AnswerFeedback } from './AnswerFeedback'
import { FlashcardDeck } from './FlashcardDeck'
import { FillBlankBoard } from './FillBlankBoard'
import { MatchBoard } from './MatchBoard'
import { QuestionPalette, SummaryTile } from './QuestionPalette'
import { hasAnswer, letterIndex } from './testNav'

type Phase = 'ready' | 'study' | 'starting' | 'question' | 'finishing' | 'error'

const TYPE_META = {
  mcq: { label: 'Multiple choice', icon: ListChecks, tour: 'test-mcq' },
  fill_blank: { label: 'Fill in the blank', icon: PenLine, tour: 'test-fill' },
  match: { label: 'Match the following', icon: Shuffle, tour: 'test-match' },
} as const

const CHEERS = ['Saved!', 'Got it!', 'Nice going!', 'Saved — keep it up!', 'On to the next one!']

// Older backends only sent first_question_text + options
const viewOf = (r: StartTestResponse): QuestionView =>
  r.question ?? { type: 'mcq', question: r.first_question_text, options: r.options }

export default function TakeTestPage() {
  const { eventId = '' } = useParams()
  const [params] = useSearchParams()
  const uploadId = params.get('upload') ?? ''
  const test = (useLocation().state as { test?: StudentTest } | null)?.test
  const student = useAppSelector((s) => s.auth.student)!
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const guide = useGuide()

  const [phase, setPhase] = useState<Phase>('ready')
  const [error, setError] = useState<string | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [paper, setPaper] = useState<QuestionView[]>([])
  const [number, setNumber] = useState(1)                       // question on screen (1-based)
  const [visited, setVisited] = useState<Set<number>>(() => new Set([1]))
  const [marked, setMarked] = useState<Set<number>>(() => new Set())
  const [reviews, setReviews] = useState<Record<number, QuestionLogEntry>>({})   // guided: answers already marked
  const [, setDraftTick] = useState(0)                           // re-render when an answer changes
  const [resetKey, setResetKey] = useState(0)                    // remount the board after "Clear response"
  const [submitting, setSubmitting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  // Guided tests: the study deck
  const [guided, setGuided] = useState(test?.mode === 'guided')
  const [deck, setDeck] = useState<Deck | null>(null)
  const [deckOpen, setDeckOpen] = useState(false)

  // Answers as the student leaves them, per question; saved to the server when they move on
  const drafts = useRef<Record<number, AnswerInput>>({})
  const savedAs = useRef<Record<number, string>>({})
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const integrity = useIntegrityGuard(sessionId)
  const inProgress = phase === 'question'
  const total = paper.length || test?.num_questions || 0
  const question = paper[number - 1] ?? null
  const review = reviews[number] ?? null

  // Ellie: the intro tour before starting, then a short tour the first time each question type appears
  useTour(question ? TYPE_META[question.type].tour : 'test-intro', phase === 'ready' || phase === 'question')

  useEffect(() => {
    if (!inProgress) return
    const t = window.setInterval(() => setElapsed((s) => s + 1), 1000)
    return () => window.clearInterval(t)
  }, [inProgress])

  useEffect(() => {
    if (!inProgress) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [inProgress])

  useEffect(() => () => exitFullscreen(), [])

  // Load the flashcards once a guided test is opened; keep checking while they're being written
  useEffect(() => {
    if (!guided || !eventId) return
    let stop = false, timer = 0
    const load = async () => {
      try {
        const d = await studentApi.flashcards(eventId, student.id)
        if (stop) return
        setDeck(d)
        if (d.status === 'generating') timer = window.setTimeout(load, 5000)
      } catch { if (!stop) setDeck({ status: 'failed', cards: [] }) }
    }
    load()
    return () => { stop = true; window.clearTimeout(timer) }
  }, [guided, eventId, student.id])

  async function start() {
    if (!uploadId) { setError('This link is missing its test details. Go back to My tests and start again.'); setPhase('error'); return }
    integrity.enterFullscreen()     // needs this click as the user gesture
    setPhase('starting')
    try {
      const r = await studentApi.startTest(student.id, uploadId, eventId)
      setSessionId(r.session_id)
      setPaper(r.questions?.length ? r.questions : [viewOf(r)])
      setNumber(1)
      if (r.mode) setGuided(r.mode === 'guided')
      setPhase('question')
      guide.say('Let’s go! You’ve got this.', 'cheer', 2200)
    } catch (e) {
      exitFullscreen()
      setError(apiError(e))
      setPhase('error')
    }
  }

  // ── answers ────────────────────────────────────────────────
  const isAnswered = (n: number) => (guided ? !!reviews[n] : hasAnswer(drafts.current[n]))
  const answeredCount = paper.reduce((c, _, i) => c + (isAnswered(i + 1) ? 1 : 0), 0)

  function setDraft(n: number, a: AnswerInput) {
    drafts.current[n] = a
    setDraftTick((t) => t + 1)
  }

  /** Queue a save so they reach the server in order; a failed one is reported, not retried. */
  function send(input: SaveAnswerInput) {
    if (!sessionId) return
    const job = queue.current.then(() => studentApi.saveAnswer(sessionId, input))
      .catch((e) => { toast.error('Answer not saved', { description: apiError(e) }) })
    queue.current = job
    return job
  }

  /** Unguided: save the answer to question n if it changed since it was last saved. */
  function persist(n: number) {
    if (guided) return
    const d = drafts.current[n] ?? {}
    const key = JSON.stringify(hasAnswer(d) ? d : {})
    if (savedAs.current[n] === key || (savedAs.current[n] === undefined && key === '{}')) return
    savedAs.current[n] = key
    send({ question_number: n, ...(d.match ? { match: d.match } : { answer_text: hasAnswer(d) ? d.answer_text ?? '' : '' }) })
  }

  function go(n: number) {
    if (n < 1 || n > total || n === number) return
    persist(number)
    setNumber(n)
    setVisited((v) => new Set(v).add(n))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // The board's own button: "Save & next" (unguided) or "Submit answer" (guided: marked straight away)
  async function submitAnswer(input: AnswerInput) {
    const n = number
    setDraft(n, input)
    if (!guided) {
      persist(n)
      const left = total - answeredCount
      if (n < total) {
        guide.say(left > 0 ? `${CHEERS[n % CHEERS.length]} ${left} to go.` : CHEERS[n % CHEERS.length], 'talk', 1800)
        go(n + 1)
      } else {
        setConfirmOpen(true)
      }
      return
    }
    if (!sessionId || submitting) return
    setSubmitting(true)
    try {
      await queue.current
      const r = await studentApi.saveAnswer(sessionId, { question_number: n, ...input })
      if (r.review) {
        setReviews((x) => ({ ...x, [n]: r.review! }))
        sayVerdict(r.review)
      }
    } catch (e) {
      toast.error('Answer not saved', { description: apiError(e) })
    } finally {
      setSubmitting(false)
    }
  }

  function toggleMark() {
    const n = number
    const on = !marked.has(n)
    setMarked((m) => { const x = new Set(m); if (on) x.add(n); else x.delete(n); return x })
    send({ question_number: n, marked: on })
    if (on) guide.say('Marked for review. Come back to it before you submit.', 'talk', 2000)
  }

  function clearResponse() {
    setDraft(number, {})
    setResetKey((k) => k + 1)
  }

  /** Guided, after seeing the feedback: the next question not answered yet (or the submit screen). */
  function nextUnanswered() {
    for (let k = 1; k <= total; k++) {
      const n = ((number - 1 + k) % total) + 1
      if (!reviews[n] && n !== number) { go(n); return }
    }
    setConfirmOpen(true)
  }

  async function submitTest() {
    if (!sessionId) return
    setSubmitting(true)
    try {
      persist(number)
      await queue.current
      const r = await studentApi.finishTest(sessionId)
      dispatch(resultSaved({ eventId, result: r, title: test?.title }))
      setConfirmOpen(false)
      finish()
    } catch (e) {
      toast.error('Couldn’t submit the test', { description: apiError(e) })
    } finally {
      setSubmitting(false)
    }
  }

  function finish() {
    setPhase('finishing')
    exitFullscreen()
    window.setTimeout(() => navigate(`/student/result/${eventId}?upload=${encodeURIComponent(uploadId)}`, { replace: true }), 1800)
  }

  function sayVerdict(q: QuestionLogEntry) {
    if (q.is_correct) guide.say('Correct! Well done.', 'cheer', 2000)
    else guide.say('Not quite. Have a look at why.', 'talk', 2200)
  }

  const pct = total ? (answeredCount / total) * 100 : 0
  const mmss = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`
  const markedCount = marked.size
  const draft = drafts.current[number]

  // ── finished: Ellie celebrates while the result loads ───────
  if (phase === 'finishing') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center" role="status">
        <Elephant mood="cheer" size={150} className="ellie-pop" />
        <h1 className="font-display text-3xl font-semibold">All done!</h1>
        <p className="text-muted-foreground">Ellie is adding up your answers…</p>
      </div>
    )
  }

  // ── guided: study the flashcards before starting ──────────
  if (phase === 'study') {
    return (
      <div className="min-h-screen px-4 py-10">
        <div className="mx-auto flex max-w-2xl flex-col gap-6 animate-fade-up">
          <div className="flex items-center justify-between gap-3">
            <Brand />
            <Button variant="ghost" size="sm" onClick={() => setPhase('ready')}>Back</Button>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">Guided test · Study first</p>
            <h1 className="mt-1 font-display text-2xl font-semibold">{test?.title ?? 'Flashcards'}</h1>
            <p className="mt-1 text-sm text-muted-foreground">Read each card, flip it to check the answer, and start the test when you feel ready.</p>
          </div>
          <DeckView deck={deck} keyboardEnabled />
          <Button size="lg" onClick={start} data-tour="test-start"><Maximize />I’m ready, start the test</Button>
        </div>
      </div>
    )
  }

  // ── pre-start / error screens ──────────────────────────────
  if (phase === 'ready' || phase === 'starting' || phase === 'error') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10">
        <Card className="w-full max-w-lg animate-fade-up">
          <CardContent className="flex flex-col gap-5 p-8">
            <Brand />
            {phase === 'error' ? (
              <>
                <div className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive-soft p-4">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
                  <p className="text-sm text-destructive-text">{error}</p>
                </div>
                <Button variant="outline" onClick={() => navigate('/student')}>Back to my tests</Button>
              </>
            ) : (
              <>
                <div>
                  <h1 className="font-display text-2xl font-semibold">{test?.title ?? 'Your test'}</h1>
                  {test && <p className="mt-1 text-sm text-muted-foreground tabular">{test.num_questions} questions · {test.max_marks} marks</p>}
                </div>
                {guided ? (
                  <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
                    <li className="flex items-center gap-2 font-semibold text-accent"><GraduationCap className="size-4" />Guided test</li>
                    <li>• Study the flashcards first. They cover the ideas in this test.</li>
                    <li>• The test opens full-screen.</li>
                    <li>• <span className="font-semibold text-foreground">After every question you’ll see if you were right</span>, the correct answer and why.</li>
                    <li>• Skip a question or mark it for review, and come back to it with Previous, Next or the question grid.</li>
                  </ul>
                ) : (
                  <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
                    <li>• The test opens full-screen.</li>
                    <li>• Questions can be multiple choice, fill in the blank, or match the following.</li>
                    <li>• Move freely with <span className="font-semibold text-foreground">Previous</span> and <span className="font-semibold text-foreground">Next</span>, change any answer, and <span className="font-semibold text-foreground">mark questions for review</span> to come back to.</li>
                    <li>• <span className="font-semibold text-foreground">Your score and the answers appear only after you submit the test.</span></li>
                  </ul>
                )}
                {guided && (
                  <Button size="lg" onClick={() => setPhase('study')} disabled={phase === 'starting'}>
                    <BookOpen />Study the flashcards
                  </Button>
                )}
                <Button size="lg" variant={guided ? 'outline' : 'default'} onClick={start} loading={phase === 'starting'} data-tour="test-start">
                  <Maximize />{phase === 'starting' ? 'Preparing your paper…' : guided ? 'Skip to the test' : 'Start test'}
                </Button>
                <Button variant="ghost" onClick={() => navigate('/student')} disabled={phase === 'starting'}>Cancel</Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }

  const meta = question ? TYPE_META[question.type] : TYPE_META.mcq
  const TypeIcon = meta.icon
  const locked = submitting || !!review
  const boardKey = `${number}-${resetKey}`
  const saveLabel = guided ? 'Submit answer' : number < total ? 'Save & next' : 'Save answer'
  const isMarked = marked.has(number)

  // ── test in progress ──────────────────────────────────────
  return (
    <div className="min-h-screen pb-28">
      <header className="sticky top-0 z-30 brand-bar shadow-[0_6px_20px_rgb(90_79_192/0.25)]">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{test?.title ?? 'Test'}</div>
            <div className="text-xs text-muted-foreground tabular">Question {number} of {total} · {answeredCount} answered</div>
          </div>
          {guided && (
            <Button size="sm" variant="ghost" onClick={() => setDeckOpen(true)} aria-label="Open the flashcards">
              <BookOpen /><span className="hidden sm:inline">Flashcards</span>
            </Button>
          )}
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground tabular" aria-label={`Time elapsed ${mmss}`}>
            <Timer className="size-4" />{mmss}
          </span>
          {integrity.warnings > 0 && (
            <Badge variant={integrity.warnings >= 3 ? 'destructive' : 'warning'} title="Tab switches recorded">
              <ShieldAlert className="size-3" />{integrity.warnings}
            </Badge>
          )}
          <Button size="sm" onClick={() => setConfirmOpen(true)}><Send />Submit test</Button>
        </div>
        <Progress value={pct} className="h-1 rounded-none" aria-label="Questions answered" />
      </header>

      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <main className="min-w-0">
          {!integrity.isFullscreen && (
            <button onClick={integrity.enterFullscreen}
              className="mb-5 flex w-full items-center justify-center gap-2 rounded-lg border border-warning/30 bg-warning-soft px-4 py-2 text-sm text-warning-text hover:brightness-110 cursor-pointer">
              <Maximize className="size-4" />You left full-screen — click to return
            </button>
          )}

          {question && (
            <div key={number} className="animate-fade-up">
              <Card data-tour="question-card">
                <CardContent className="p-6 sm:p-7">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground tabular">Question {number} of {total}</p>
                    <Badge variant="accent"><TypeIcon className="size-3" />{meta.label}</Badge>
                    {isMarked && <Badge variant="warning"><Flag className="size-3" />Marked for review</Badge>}
                  </div>
                  {question.type !== 'fill_blank' && (
                    <h2 className="mt-3 text-lg font-semibold leading-relaxed sm:text-xl">{question.question}</h2>
                  )}
                  {question.type === 'fill_blank' && (
                    <h2 className="mt-3 text-base font-semibold text-muted-foreground">Complete the sentence:</h2>
                  )}
                </CardContent>
              </Card>
              <div className="mt-5">
                {question.type === 'mcq' && (
                  <AnswerBoard key={boardKey} options={question.options} locked={locked} submitting={submitting} submitLabel={saveLabel}
                    initial={review?.selected_index ?? letterIndex(draft?.answer_text)}
                    onChange={(i) => setDraft(number, i === null ? {} : { answer_text: String.fromCharCode(65 + i) })}
                    reveal={review && review.correct_index != null ? { correct: review.correct_index, chosen: review.selected_index ?? -1 } : null}
                    keyboardEnabled={!integrity.showWarning && !guide.touring && !review && !deckOpen && !confirmOpen}
                    onSubmit={(i) => submitAnswer({ answer_text: String.fromCharCode(65 + i) })} />
                )}
                {question.type === 'fill_blank' && (
                  <FillBlankBoard key={boardKey} question={question.question} locked={locked} submitting={submitting} submitLabel={saveLabel}
                    initial={review?.student_answer ?? draft?.answer_text ?? ''}
                    onChange={(text) => setDraft(number, { answer_text: text })}
                    onSubmit={(text) => submitAnswer({ answer_text: text })} />
                )}
                {question.type === 'match' && (
                  <MatchBoard key={boardKey} left={question.left} right={question.right} locked={locked} submitting={submitting} submitLabel={saveLabel}
                    initial={draft?.match ?? null}
                    onChange={(picks) => setDraft(number, { match: picks })}
                    onSubmit={(picks) => submitAnswer({ match: picks })} />
                )}
              </div>
              {review && (
                <AnswerFeedback review={review} last={false} onNext={nextUnanswered}
                  nextLabel={answeredCount >= total ? 'Finish the test' : 'Next unanswered question'} />
              )}
            </div>
          )}
        </main>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <QuestionPalette total={total} current={number} visited={visited} marked={marked} answered={isAnswered} onGo={go} />
        </aside>
      </div>

      {/* Previous · Mark for review · Clear · Next */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur" aria-label="Move between questions">
        {/* right padding keeps Next clear of Ellie’s button in the corner */}
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 py-3 pl-4 pr-20 sm:pr-24">
          <Button variant="outline" onClick={() => go(number - 1)} disabled={number <= 1}><ChevronLeft />Previous</Button>
          <Button variant={isMarked ? 'accent' : 'ghost'} onClick={toggleMark} aria-pressed={isMarked}>
            <Flag className={cn(isMarked && 'fill-current text-warning')} />{isMarked ? 'Unmark review' : 'Mark for review'}
          </Button>
          {!guided && hasAnswer(draft) && (
            <Button variant="ghost" onClick={clearResponse}><Eraser /><span className="hidden sm:inline">Clear response</span></Button>
          )}
          <div className="flex-1" />
          {number < total
            ? <Button onClick={() => go(number + 1)}>Next<ChevronRight /></Button>
            : <Button onClick={() => setConfirmOpen(true)}><Send />Submit test</Button>}
        </div>
      </nav>

      {/* submit: a summary first, so nothing is left behind by accident */}
      <Dialog open={confirmOpen} onOpenChange={(o) => !submitting && setConfirmOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit the test?</DialogTitle>
            <DialogDescription>
              You can’t change your answers after submitting.
              {total - answeredCount > 0 ? ' Unanswered questions score 0 marks.' : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-2 text-center">
            <SummaryTile label="Answered" value={answeredCount} tone="success" />
            <SummaryTile label="Not answered" value={total - answeredCount} tone={total - answeredCount ? 'destructive' : 'muted'} />
            <SummaryTile label="Marked for review" value={markedCount} tone={markedCount ? 'warning' : 'muted'} />
          </div>
          {(markedCount > 0 || total - answeredCount > 0) && (
            <div className="flex flex-wrap gap-1.5">
              {paper.map((_, i) => i + 1).filter((n) => marked.has(n) || !isAnswered(n)).map((n) => (
                <button key={n} type="button" onClick={() => { setConfirmOpen(false); go(n) }}
                  className="rounded-md border border-border px-2.5 py-1 text-sm tabular hover:border-accent/50 hover:bg-accent-soft">
                  Q{n}{marked.has(n) ? ' · review' : ''}{!isAnswered(n) ? ' · empty' : ''}
                </button>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={submitting}>Keep working</Button>
            <Button onClick={submitTest} loading={submitting}><Send />Submit test</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* guided: flashcards stay available during the test */}
      <Dialog open={deckOpen} onOpenChange={setDeckOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><BookOpen className="size-5 text-accent" />Flashcards</DialogTitle>
            <DialogDescription>Revise any time. Your place in the test is kept.</DialogDescription>
          </DialogHeader>
          <DeckView deck={deck} keyboardEnabled={deckOpen} />
        </DialogContent>
      </Dialog>

      {/* integrity warning */}
      <Dialog open={integrity.showWarning} onOpenChange={(o) => !o && integrity.dismissWarning()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ShieldAlert className="size-5 text-warning" />Stay on the test</DialogTitle>
            <DialogDescription>
              Leaving the test window was recorded — warning <strong className="text-foreground tabular">{Math.min(integrity.warnings, 3)} of 3</strong>.
              {integrity.flagged ? ' This attempt is now flagged for your teacher to review.' : ' After three, the attempt is flagged for review.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => { integrity.dismissWarning(); integrity.enterFullscreen() }}>Return to the test</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function DeckView({ deck, keyboardEnabled }: { deck: Deck | null; keyboardEnabled: boolean }) {
  if (deck?.cards.length) {
    return (
      <div className="flex flex-col gap-2">
        <FlashcardDeck cards={deck.cards} keyboardEnabled={keyboardEnabled} />
        {deck.status === 'generating' && <p className="text-center text-xs text-muted-foreground">More cards are still being written…</p>}
      </div>
    )
  }
  if (!deck || deck.status === 'generating') {
    return (
      <Card><CardContent className="flex flex-col items-center gap-3 p-10 text-center" role="status">
        <Loader2 className="size-6 animate-spin text-accent" />
        <p className="font-semibold">Ellie is writing your flashcards…</p>
        <p className="text-sm text-muted-foreground">This can take a minute or two the first time. You can also start the test now.</p>
      </CardContent></Card>
    )
  }
  return (
    <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
      Flashcards couldn’t be prepared for this test. You can still take it, and you’ll see the answer after every question.
    </CardContent></Card>
  )
}
