import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft, Award, Mic, Trophy } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { voiceAppName, VoiceResultDetails } from '@/components/VoiceResultDetails'
import { fromUtc } from '@/lib/utils'
import { apiError } from '@/services/http'
import { studentApi } from '@/services/studentApi'
import { useAppSelector } from '@/store'
import type { VoiceResult } from '@/types/api'

/** A student's voice assessment result: score, grade, the teacher's settings and every swara. */
export default function VoiceResultPage() {
  const { eventId = '' } = useParams()
  const student = useAppSelector((s) => s.auth.student)!
  const [result, setResult] = useState<VoiceResult | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    studentApi.voiceResult(eventId, student.roll).then(setResult).catch((e) => setError(apiError(e)))
  }, [eventId, student.roll])

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 animate-fade-up">
      <Button asChild variant="ghost" size="sm" className="-ml-2 mb-3"><Link to="/student"><ArrowLeft />My tests</Link></Button>
      {error && <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">{error}</CardContent></Card>}
      {!result && !error && <Skeleton className="h-96 rounded-xl" />}
      {result && (
        <Card>
          <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <Badge variant="accent"><Mic className="size-3" />Voice assessment · {voiceAppName(result.settings ?? result.voice.settings)}</Badge>
                <h1 className="mt-2 font-display text-2xl font-semibold">{result.title}</h1>
                <p className="text-sm text-muted-foreground">
                  {result.teacher_name && `${result.teacher_name} · `}
                  {result.completed_at ? `Sung ${fromUtc(result.completed_at).format('D MMM YYYY, h:mm a')}` : 'Completed'}
                </p>
              </div>
              <div className="text-right">
                <p className="flex items-center justify-end gap-2 text-3xl font-bold tabular">
                  <Trophy className="size-6 text-warning" />{result.score}<span className="text-lg text-muted-foreground">/ {result.max_marks}</span>
                </p>
                <p className="text-sm font-semibold text-muted-foreground">{result.grade}</p>
              </div>
            </div>
            <VoiceResultDetails voice={{ ...result.voice, settings: result.settings ?? result.voice.settings }} />
            <p className="text-xs text-muted-foreground">
              The score is your average voice match across the notes the microphone heard: how close each note was to the
              teacher’s note, within the scoring strictness your teacher chose.
            </p>
            {result.certificate && (
              <Button asChild className="self-start"><Link to={`/student/certificate/${result.event_id}`}><Award />Certificate</Link></Button>
            )}
          </CardContent>
        </Card>
      )}
    </main>
  )
}
