import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, Download, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { AnswerDonut } from '@/components/AnswerDonut'
import { QuestionReview } from '@/components/QuestionReview'
import type { SongTeacherTools } from '@/components/SongResultDetails'
import type { VoiceTeacherTools } from '@/components/VoiceResultDetails'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { apiError } from '@/services/http'
import type { EventResults, ResultRow, ResultStatus } from '@/types/api'
import { ClassChart } from './ClassChart'

const STATUS_BADGE: Record<ResultStatus, 'success' | 'accent' | 'warning' | 'destructive' | 'default'> = {
  Completed: 'success', 'In Progress': 'accent', Pending: 'warning', 'No Show': 'destructive', 'Not Booked': 'default', 'Not Attempted': 'default',
}
const FILTERS: ('All' | ResultStatus)[] = ['All', 'Completed', 'In Progress', 'Not Attempted', 'No Show']

/** One test's results: stats, class chart, status filters and the per-student table.
 *  Shared by the teacher Results page and the admin console. */
export function ResultsBoard({ eventId, fetchResults, exportHref, onLoaded, actions, rowAction, songTools, voiceTools }: {
  eventId: string
  fetchResults: (eventId: string) => Promise<EventResults>
  exportHref: string
  onLoaded?: (rows: ResultRow[]) => void
  actions?: ReactNode                              // extra buttons beside Refresh / Export
  rowAction?: (row: ResultRow) => ReactNode        // e.g. a per-student certificate link
  voiceTools?: (row: ResultRow) => VoiceTeacherTools   // teacher: play voice assessment recordings
  songTools?: (row: ResultRow, reload: () => Promise<void>) => SongTeacherTools   // teacher: listen to and re-mark song recordings
}) {
  const [rows, setRows] = useState<ResultRow[] | null>(null)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All')
  const [open, setOpen] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setRows(null)
    setRefreshing(true)
    try {
      const r = (await fetchResults(eventId)).results
      setRows(r)
      onLoaded?.(r)
    } catch (e) { toast.error(apiError(e)); setRows([]) }
    finally { setRefreshing(false) }
    // fetchResults/onLoaded are stable per page; reload only when the test changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId])
  useEffect(() => { setOpen(null); setFilter('All'); load() }, [load])

  const counts = useMemo(() => {
    const c: Record<string, number> = { All: rows?.length ?? 0 }
    rows?.forEach((r) => { c[r.status] = (c[r.status] ?? 0) + 1 })
    return c
  }, [rows])

  const completed = rows?.filter((r) => r.status === 'Completed') ?? []
  const avgPct = completed.length
    ? Math.round(completed.reduce((s, r) => s + (Number(r.total) / (r.max_marks || 1)) * 100, 0) / completed.length)
    : null
  const shown = rows?.filter((r) => filter === 'All' || r.status === filter) ?? []

  return (
    <div>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => load(true)} loading={refreshing}><RefreshCw />Refresh</Button>
        {actions}
        <Button size="sm" asChild><a href={exportHref} download data-tour="results-export"><Download />Export Excel</a></Button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="On roster" value={rows ? counts.All : null} />
        <Stat label="Completed" value={rows ? (counts.Completed ?? 0) : null} />
        <Stat label="Not attempted" value={rows ? (counts['Not Attempted'] ?? 0) + (counts['Not Booked'] ?? 0) : null} />
        <Stat label="Average score" value={rows ? (avgPct === null ? '—' : `${avgPct}%`) : null} />
      </div>

      {rows && <ClassChart rows={rows} />}

      <div className="mt-6 flex flex-wrap gap-2" role="tablist" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
            className={cn('rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
              filter === f ? 'border-transparent bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground')}>
            {f} <span className="tabular opacity-70">({counts[f] ?? 0})</span>
          </button>
        ))}
      </div>

      <Card className="mt-4 overflow-hidden" data-tour="results-table">
        {!rows ? (
          <div className="flex flex-col gap-2 p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : shown.length === 0 ? (
          <p className="p-10 text-center text-sm text-muted-foreground">{rows.length ? 'No students match this filter.' : 'No students on this roster yet.'}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Roll no.</TableHead><TableHead>Name</TableHead><TableHead>Status</TableHead>
                <TableHead className="text-right">Marks</TableHead><TableHead className="text-center">Grade</TableHead>
                {rowAction && <TableHead className="w-12"><span className="sr-only">Certificate</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => {
                const isOpen = open === r.roll_number
                const absent = r.grade === 'Absent' || r.status === 'No Show'
                return (
                  <Fragment key={r.roll_number}>
                    <TableRow className={cn(isOpen && 'bg-accent-soft/40')}>
                      <TableCell className="font-mono text-xs">{r.roll_number}</TableCell>
                      <TableCell>
                        {r.breakdown ? (
                          <button onClick={() => setOpen(isOpen ? null : r.roll_number)} aria-expanded={isOpen}
                            className="inline-flex items-center gap-1.5 font-semibold text-accent hover:underline underline-offset-4 cursor-pointer">
                            {r.student_name}<ChevronDown className={cn('size-3.5 transition-transform', isOpen && 'rotate-180')} />
                          </button>
                        ) : <span className="font-medium">{r.student_name}</span>}
                      </TableCell>
                      <TableCell><Badge variant={STATUS_BADGE[r.status]}>{r.status}</Badge></TableCell>
                      <TableCell className="text-right tabular">
                        {r.status === 'Completed' ? <><span className="font-semibold">{r.total}</span><span className="text-muted-foreground"> / {r.max_marks}</span></> : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className={cn('text-center font-bold', gradeTone(r, absent))}>
                        {r.grade && r.grade !== '-' ? r.grade : '—'}
                      </TableCell>
                      {rowAction && <TableCell className="w-12 text-right">{rowAction(r)}</TableCell>}
                    </TableRow>
                    {isOpen && r.breakdown && (
                      <TableRow className="bg-muted/50 hover:bg-muted/50">
                        <TableCell colSpan={rowAction ? 6 : 5} className="p-0">
                          <div className="grid gap-6 p-6 animate-fade-up md:grid-cols-[minmax(240px,320px)_1fr]">
                            {r.breakdown.questions?.[0]?.voice || r.breakdown.questions?.[0]?.song ? (
                              <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-border bg-card p-5 text-center">
                                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{r.breakdown.questions[0].song ? 'Song score' : 'Voice match'}</span>
                                <span className="text-4xl font-bold tabular">{r.total}<span className="text-lg text-muted-foreground"> / {r.max_marks}</span></span>
                                <span className="text-sm font-semibold text-muted-foreground">{r.grade}</span>
                              </div>
                            ) : (
                              <AnswerDonut correct={r.breakdown.correct} wrong={r.breakdown.wrong} unanswered={r.breakdown.unanswered}
                                marks={`${r.total} / ${r.max_marks}`} size={140} />
                            )}
                            <div className={cn('pr-1', !r.breakdown.questions?.[0]?.song && 'max-h-80 overflow-y-auto')}>
                              {r.breakdown.questions ? (
                                <QuestionReview voiceTools={voiceTools?.(r)} songTools={songTools?.(r, () => load(true))} items={r.breakdown.questions.map((q) => ({
                                  ...q, marks: q.marks_awarded ?? null, maxMarks: q.max_marks ?? null,
                                }))} />
                              ) : (
                                <p className="text-sm text-muted-foreground">Question-by-question answers weren’t saved for this attempt — it was taken before answer tracking was added.</p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  )
}

// Colour the grade by how well the student did — never green for a failing grade
function gradeTone(r: ResultRow, absent: boolean) {
  if (absent) return 'text-destructive-text'
  if (r.status !== 'Completed' || !r.max_marks) return 'text-muted-foreground'
  const pct = (Number(r.total) / r.max_marks) * 100
  return pct >= 60 ? 'text-success-text' : pct >= 40 ? 'text-warning-text' : 'text-destructive-text'
}

function Stat({ label, value }: { label: string; value: number | string | null }) {
  return (
    <Card>
      <CardContent className="p-4">
        {value === null ? <Skeleton className="h-8 w-12" /> : <div className="text-2xl font-bold tabular">{value}</div>}
        <div className="mt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      </CardContent>
    </Card>
  )
}
