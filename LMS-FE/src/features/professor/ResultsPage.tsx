import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Award } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { ResultsBoard } from '@/components/results/ResultsBoard'
import { TestTypeBadge } from '@/components/TestType'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTour } from '@/features/guide/guideContext'
import { professorApi } from '@/services/professorApi'
import { useAppSelector } from '@/store'
import type { CertificateSettings, ResultRow } from '@/types/api'
import { EventPicker, useSelectedEvent } from './EventPicker'

export default function ResultsPage() {
  const token = useAppSelector((s) => s.auth.professor!.token)
  const { events, eventId, event, select } = useSelectedEvent()
  const [hasRows, setHasRows] = useState(false)
  const [certs, setCerts] = useState<CertificateSettings | null>(null)
  useTour('prof-results', hasRows)

  // The super admin decides per school whether teachers can issue certificates
  useEffect(() => { professorApi.me().then((m) => setCerts(m.certificates ?? null)).catch(() => {}) }, [])

  const eligible = (r: ResultRow) =>
    r.status === 'Completed' && !!r.max_marks && (Number(r.total) / r.max_marks) * 100 >= (certs?.min_pct ?? 0)
  const certLink = (roll?: string) =>
    `/teacher/certificates/${eventId}${roll ? `?roll=${encodeURIComponent(roll)}` : ''}`

  return (
    <div className="animate-fade-up">
      <PageHeader title="Results" description="Click a student’s name to see how they answered." />
      <EventPicker events={events} value={eventId} onChange={select} />
      {event && <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">Test type <TestTypeBadge test={event} /></p>}
      {eventId && (
        <ResultsBoard eventId={eventId} fetchResults={professorApi.results} exportHref={professorApi.exportUrl(eventId, token)}
          voiceTools={(r) => ({
            audioUrl: professorApi.voiceFileUrl(eventId, r.roll_number, 'audio', token),
            videoUrl: professorApi.voiceFileUrl(eventId, r.roll_number, 'video', token),
          })}
          songTools={(r, reload) => ({
            videoUrl: professorApi.songFileUrl(eventId, r.roll_number, 'video', token),
            audioUrl: professorApi.songFileUrl(eventId, r.roll_number, 'audio', token),
            faceUrl: professorApi.songFileUrl(eventId, r.roll_number, 'face', token),
            save: async (score, comment) => { await professorApi.songScore(eventId, r.roll_number, score, comment); await reload() },
          })}
          onLoaded={(rows) => setHasRows(rows.length > 0)}
          actions={certs?.enabled ? (
            <Button variant="outline" size="sm" asChild>
              <Link to={certLink()} target="_blank" rel="noopener"><Award />Certificates</Link>
            </Button>
          ) : undefined}
          rowAction={certs?.enabled ? (r) => eligible(r) ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon" variant="ghost" className="size-8 text-accent" asChild>
                  <Link to={certLink(r.roll_number)} target="_blank" rel="noopener" aria-label={`Certificate for ${r.student_name}`}><Award /></Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Certificate</TooltipContent>
            </Tooltip>
          ) : null : undefined} />
      )}
      {events?.length === 0 && <p className="mt-8 text-sm text-muted-foreground">No events yet.</p>}
    </div>
  )
}
